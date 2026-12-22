const { createHash, randomBytes, randomInt, timingSafeEqual } = require('crypto');
const express = require('express');
const pagina = require('./pagina');
const { dividir, montarPrevias, buscarPrevia } = require('./preferencias');
const { sortear, gerarId } = require('./sorteio');

const MAX_TENTATIVAS = 5;
const MAX_PARTICIPANTES = 100;
const DIAS_SESSAO = 60;
const ENVIOS_SIMULTANEOS = 3;

class ErroApi extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

const hash = (texto) => createHash('sha256').update(texto).digest('hex');

function lerEmail(valor) {
  const email = typeof valor === 'string' ? valor.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s\p{Cc}@<>(),;:"\\[\]]+@[^\s\p{Cc}@<>(),;:"\\[\]]+\.[^\s\p{Cc}@<>(),;:"\\[\]]{2,}$/u.test(email)) {
    throw new ErroApi(400, 'Confira o email digitado.');
  }
  return email;
}

function lerNome(valor, rotulo, max) {
  const nome = typeof valor === 'string' ? valor.replace(/[\s\p{Cc}]+/gu, ' ').trim() : '';
  if (!nome) throw new ErroApi(400, `Preencha ${rotulo}.`);
  if (nome.length > max) throw new ErroApi(400, `Use no máximo ${max} letras em ${rotulo}.`);
  return nome;
}

function lerPreferencias(valor) {
  if (valor == null) return null;
  if (typeof valor !== 'string') throw new ErroApi(400, 'Confira as preferências.');
  const texto = valor.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]+/gu, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (texto.length > 1000) throw new ErroApi(400, 'Use no máximo 1000 letras nas preferências.');
  return texto || null;
}

const verPreferencias = ({ preferencias, previas }) =>
  preferencias ? { texto: preferencias, partes: dividir(preferencias), previas: previas || [] } : null;

// responsavelAdiciona deixa quem organiza cadastrar os outros sem validação de email.
// Só para uso local: publicado, permitiria mandar email para qualquer pessoa.
// segundoPlano mantém o processo vivo até os emails saírem (na Vercel é o waitUntil).
function criarApp(app, { db, carteiro, baseUrl, trustProxy = 0, segundoPlano = () => {}, responsavelAdiciona = false, previa = buscarPrevia }) {
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  const { consultar, transacao } = db;
  const opcoesCookie = { httpOnly: true, sameSite: 'lax', secure: baseUrl.startsWith('https://'), path: '/' };

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: https:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });

  const api = express.Router();
  api.use(express.json({ limit: '10kb' }));
  api.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    req.body ??= {};
    const token = /(?:^|;\s*)sessao=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
    if (token) {
      req.tokenHash = hash(token);
      const [sessao] = await consultar('SELECT email FROM sessoes WHERE token_hash = $1 AND expira_em > now()', [req.tokenHash]);
      req.email = sessao?.email;
    }
    next();
  });

  const autenticado = (req, res, next) =>
    next(req.email ? undefined : new ErroApi(401, 'Valide seu email para continuar.'));

  // Conta no banco, porque na Vercel cada instância tem a sua própria memória.
  async function dentroDoLimite(chave, max) {
    const [uso] = await consultar(
      `INSERT INTO limites AS l (chave, usos, ate) VALUES ($1, 1, now() + interval '1 hour')
       ON CONFLICT (chave) DO UPDATE SET
         usos = CASE WHEN l.ate <= now() THEN 1 ELSE l.usos + 1 END,
         ate = CASE WHEN l.ate <= now() THEN excluded.ate ELSE l.ate END
       RETURNING usos`,
      [hash(chave)]
    );
    return uso.usos <= max;
  }

  // ---------- Validação de email ----------

  api.post('/codigo', async (req, res) => {
    const email = lerEmail(req.body.email);
    if (!(await dentroDoLimite(`ip:${req.ip}`, 40)) || !(await dentroDoLimite(`email:${email}`, 5))) {
      throw new ErroApi(429, 'Muitos códigos pedidos. Tente de novo em uma hora.');
    }
    await consultar('DELETE FROM limites WHERE ate <= now()');
    await consultar('DELETE FROM codigos WHERE expira_em <= now()');
    const codigo = String(randomInt(1000000)).padStart(6, '0');
    await consultar(
      `INSERT INTO codigos (email, hash, expira_em) VALUES ($1, $2, now() + interval '10 minutes')
       ON CONFLICT (email) DO UPDATE SET hash = excluded.hash, expira_em = excluded.expira_em, tentativas = 0`,
      [email, hash(`${email}:${codigo}`)]
    );
    try {
      await carteiro.enviarCodigo({ email, codigo });
    } catch (erro) {
      console.error('Falha ao enviar código:', erro.message);
      throw new ErroApi(502, 'Não conseguimos enviar o email agora. Tente de novo em instantes.');
    }
    res.json({ ok: true });
  });

  api.post('/entrar', async (req, res) => {
    const email = lerEmail(req.body.email);
    const codigo = String(req.body.codigo ?? '').replace(/\D/g, '');
    // Conta a tentativa antes de conferir, para pedidos simultâneos não furarem o limite.
    const [salvo] = await consultar(
      'UPDATE codigos SET tentativas = tentativas + 1 WHERE email = $1 AND expira_em > now() AND tentativas < $2 RETURNING hash',
      [email, MAX_TENTATIVAS]
    );
    if (!salvo) throw new ErroApi(400, 'Este código não vale mais. Peça outro.');
    if (!timingSafeEqual(Buffer.from(salvo.hash), Buffer.from(hash(`${email}:${codigo}`)))) {
      throw new ErroApi(400, 'Código incorreto. Confira o email e tente de novo.');
    }
    const token = randomBytes(32).toString('hex');
    await transacao(async (q) => {
      const usados = await q('DELETE FROM codigos WHERE email = $1 AND hash = $2 RETURNING email', [email, salvo.hash]);
      if (!usados.length) throw new ErroApi(400, 'Este código não vale mais. Peça outro.');
      await q('DELETE FROM sessoes WHERE expira_em <= now()');
      await q('INSERT INTO sessoes VALUES ($1, $2, now() + make_interval(days => $3))', [hash(token), email, DIAS_SESSAO]);
    });
    res.cookie('sessao', token, { ...opcoesCookie, maxAge: DIAS_SESSAO * 24 * 60 * 60 * 1000 });
    res.json({ email });
  });

  api.get('/eu', (req, res) => res.json({ email: req.email ?? null }));

  api.post('/sair', async (req, res) => {
    if (req.tokenHash) await consultar('DELETE FROM sessoes WHERE token_hash = $1', [req.tokenHash]);
    res.clearCookie('sessao', opcoesCookie);
    res.json({ ok: true });
  });

  // ---------- Sorteios ----------

  // Dentro de transação, travar = true segura o sorteio: ninguém entra, sai ou
  // sorteia ao mesmo tempo.
  async function buscar(q, id, travar = false) {
    const codigo = String(id).toUpperCase();
    const [sorteio] = /^[A-Z0-9]{1,12}$/.test(codigo)
      ? await q(
          `SELECT *, COALESCE(enviando_ate > now(), false) AS enviando FROM sorteios
           WHERE id = $1 AND status <> 'cancelado' ${travar ? 'FOR UPDATE' : ''}`,
          [codigo]
        )
      : [];
    if (!sorteio) throw new ErroApi(404, 'Não achamos esse sorteio. Confira o ID.');
    return sorteio;
  }

  function exigirResponsavel(sorteio, email) {
    if (sorteio.organizador_email !== email) throw new ErroApi(403, 'Só a pessoa responsável pode fazer isso.');
  }

  function exigirAberto(sorteio) {
    if (sorteio.status !== 'aberto') throw new ErroApi(409, 'Este sorteio já foi feito.');
  }

  // Abre os links antes da transação, para não segurar o sorteio enquanto o site responde.
  async function prepararPreferencias(valor, email) {
    const preferencias = lerPreferencias(valor);
    const buscar = preferencias && dividir(preferencias).some((p) => p.url) && (await dentroDoLimite(`previa:${email}`, 100));
    return { preferencias, previas: buscar ? await montarPrevias(preferencias, previa) : [] };
  }

  async function detalhes(id, email) {
    const sorteio = await buscar(consultar, id);
    const pessoas = await consultar('SELECT id, nome, email, envio, tirou_id, preferencias, previas FROM participantes WHERE sorteio_id = $1 ORDER BY id', [sorteio.id]);
    // Várias pessoas podem usar o mesmo email (ex.: uma mãe e o filho).
    const minhas = email ? pessoas.filter((p) => p.email === email) : [];
    const souResponsavel = Boolean(email) && sorteio.organizador_email === email;
    return {
      id: sorteio.id,
      nome: sorteio.nome,
      organizador: sorteio.organizador_nome,
      status: sorteio.status,
      souResponsavel,
      participo: minhas.length > 0,
      total: pessoas.length,
      // Só quem entrou com o email da pessoa recebe quem ela tirou.
      resultados: sorteio.status !== 'sorteado' ? [] : minhas.map((p) => {
        const tirou = pessoas.find((t) => t.id === p.tirou_id);
        return { de: p.nome, nome: tirou.nome, preferencias: verPreferencias(tirou) };
      }),
      enviando: sorteio.enviando,
      podeAdicionar: souResponsavel && responsavelAdiciona,
      // Quem só tem o link vê quantas pessoas há, não os nomes. Emails e envio, só quem organiza.
      participantes: (souResponsavel || minhas.length ? pessoas : []).map((p) => ({
        id: p.id,
        nome: p.nome,
        eu: minhas.includes(p),
        ...((souResponsavel || minhas.includes(p)) && { preferencias: verPreferencias(p) }),
        ...(souResponsavel && { email: p.email, envio: p.envio }),
      })),
    };
  }

  async function adicionar(q, sorteioId, { nome, email, preferencias, previas }, { porOutro = false, outraPessoa = false } = {}) {
    const pessoas = await q('SELECT nome, email FROM participantes WHERE sorteio_id = $1', [sorteioId]);
    // Repetir o email só de propósito, para ninguém entrar duas vezes sem querer.
    if (!outraPessoa && pessoas.some((p) => p.email === email)) {
      throw new ErroApi(409, porOutro ? 'Este email já está neste sorteio.' : 'Você já está neste sorteio.');
    }
    if (pessoas.some((p) => p.nome.toLocaleLowerCase('pt-BR') === nome.toLocaleLowerCase('pt-BR'))) {
      throw new ErroApi(409, `Já tem ${nome} neste sorteio. Use também o sobrenome.`);
    }
    if (pessoas.length >= MAX_PARTICIPANTES) throw new ErroApi(409, 'Este sorteio está cheio.');
    await q('INSERT INTO participantes (sorteio_id, nome, email, preferencias, previas) VALUES ($1, $2, $3, $4, $5)', [sorteioId, nome, email, preferencias, JSON.stringify(previas)]);
  }

  const RESUMO = `
    SELECT s.id, s.nome, s.organizador_nome AS organizador, s.status,
           (SELECT COUNT(*)::int FROM participantes p WHERE p.sorteio_id = s.id) AS participantes
    FROM sorteios s`;

  api.get('/sorteios', async (req, res) => {
    // Cada pessoa só vê os sorteios que organiza ou de que participa.
    const meus = req.email
      ? await consultar(
          `${RESUMO} WHERE s.status <> 'cancelado' AND (s.organizador_email = $1
             OR EXISTS (SELECT 1 FROM participantes p WHERE p.sorteio_id = s.id AND p.email = $1))
           ORDER BY COALESCE(s.sorteado_em, s.criado_em) DESC LIMIT 100`,
          [req.email]
        )
      : [];
    res.json({ abertos: meus.filter((s) => s.status === 'aberto'), feitos: meus.filter((s) => s.status === 'sorteado') });
  });

  api.post('/sorteios', autenticado, async (req, res) => {
    const nome = lerNome(req.body.nome, 'o nome do sorteio', 60);
    const seuNome = lerNome(req.body.seuNome, 'o seu nome', 40);
    if (!(await dentroDoLimite(`criar:${req.email}`, 10))) {
      throw new ErroApi(429, 'Você criou muitos sorteios. Tente mais tarde.');
    }
    const gostos = await prepararPreferencias(req.body.preferencias, req.email);
    const id = await transacao(async (q) => {
      let novo;
      do {
        [novo] = await q(
          `INSERT INTO sorteios (id, nome, organizador_nome, organizador_email) VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO NOTHING RETURNING id`,
          [gerarId(), nome, seuNome, req.email]
        );
      } while (!novo);
      if (req.body.participar !== false) await adicionar(q, novo.id, { nome: seuNome, email: req.email, ...gostos });
      return novo.id;
    });
    res.status(201).json(await detalhes(id, req.email));
  });

  api.get('/sorteios/:id', async (req, res) => {
    res.json(await detalhes(req.params.id, req.email));
  });

  api.delete('/sorteios/:id', autenticado, async (req, res) => {
    await transacao(async (q) => {
      const sorteio = await buscar(q, req.params.id, true);
      exigirResponsavel(sorteio, req.email);
      exigirAberto(sorteio);
      await q("UPDATE sorteios SET status = 'cancelado' WHERE id = $1", [sorteio.id]);
    });
    res.json({ ok: true });
  });

  api.post('/sorteios/:id/participantes', autenticado, async (req, res) => {
    const porOutro = req.body.email !== undefined;
    const nome = lerNome(req.body.nome, porOutro ? 'o nome' : 'o seu nome', 40);
    const email = porOutro ? lerEmail(req.body.email) : req.email;
    const gostos = await prepararPreferencias(req.body.preferencias, req.email);
    await transacao(async (q) => {
      const sorteio = await buscar(q, req.params.id, true);
      exigirAberto(sorteio);
      if (porOutro) {
        exigirResponsavel(sorteio, req.email);
        if (!responsavelAdiciona) throw new ErroApi(403, 'Cada pessoa precisa entrar com o próprio email.');
      }
      await adicionar(q, sorteio.id, { nome, email, ...gostos }, { porOutro, outraPessoa: req.body.outraPessoa === true });
    });
    res.status(201).json(await detalhes(req.params.id, req.email));
  });

  api.delete('/sorteios/:id/participantes/:pessoa', autenticado, async (req, res) => {
    const pessoaId = /^\d{1,9}$/.test(req.params.pessoa) ? Number(req.params.pessoa) : 0;
    await transacao(async (q) => {
      const sorteio = await buscar(q, req.params.id, true);
      exigirAberto(sorteio);
      const [pessoa] = await q('SELECT id, email FROM participantes WHERE id = $1 AND sorteio_id = $2', [pessoaId, sorteio.id]);
      if (!pessoa) throw new ErroApi(404, 'Essa pessoa não está mais no sorteio.');
      if (pessoa.email !== req.email) exigirResponsavel(sorteio, req.email);
      await q('DELETE FROM participantes WHERE id = $1', [pessoa.id]);
    });
    res.json(await detalhes(req.params.id, req.email));
  });

  // Vale também depois do sorteio: quem tirou a pessoa vê a versão nova no site.
  api.put('/sorteios/:id/participantes/:pessoa/preferencias', autenticado, async (req, res) => {
    const pessoaId = /^\d{1,9}$/.test(req.params.pessoa) ? Number(req.params.pessoa) : 0;
    const gostos = await prepararPreferencias(req.body.preferencias, req.email);
    await transacao(async (q) => {
      const sorteio = await buscar(q, req.params.id, true);
      const [pessoa] = await q('SELECT id, email FROM participantes WHERE id = $1 AND sorteio_id = $2', [pessoaId, sorteio.id]);
      if (!pessoa) throw new ErroApi(404, 'Essa pessoa não está mais no sorteio.');
      if (pessoa.email !== req.email) exigirResponsavel(sorteio, req.email);
      await q('UPDATE participantes SET preferencias = $1, previas = $2 WHERE id = $3', [gostos.preferencias, JSON.stringify(gostos.previas), pessoa.id]);
    });
    res.json(await detalhes(req.params.id, req.email));
  });

  // ---------- Sortear e enviar ----------

  // enviando_ate é uma reserva curta, renovada a cada email. Se o servidor cair
  // no meio, ela vence sozinha e o botão de reenviar volta a aparecer.
  const RESERVA = "now() + interval '2 minutes'";

  async function enviarPendentes(sorteio) {
    const fila = await consultar(
      `SELECT p.id, p.nome, p.email, t.nome AS tirou, t.preferencias, t.previas FROM participantes p
       JOIN participantes t ON t.id = p.tirou_id
       WHERE p.sorteio_id = $1 AND p.envio = 'pendente' ORDER BY p.id`,
      [sorteio.id]
    );
    const trabalhar = async () => {
      for (let p = fila.shift(); p; p = fila.shift()) {
        let envio = 'enviado';
        try {
          await carteiro.enviarResultado({
            email: p.email, nome: p.nome, tirou: p.tirou, preferencias: verPreferencias(p), sorteioNome: sorteio.nome, sorteioId: sorteio.id,
          });
        } catch (erro) {
          envio = 'falhou';
          console.error(`Falha ao enviar resultado do sorteio ${sorteio.id}:`, erro.message);
        }
        await consultar('UPDATE participantes SET envio = $1 WHERE id = $2', [envio, p.id]);
        await consultar(`UPDATE sorteios SET enviando_ate = ${RESERVA} WHERE id = $1`, [sorteio.id]);
      }
    };
    await Promise.all(Array.from({ length: ENVIOS_SIMULTANEOS }, trabalhar));
    await consultar('UPDATE sorteios SET enviando_ate = NULL WHERE id = $1', [sorteio.id]);
  }

  const enviarEmSegundoPlano = (sorteio) =>
    segundoPlano(enviarPendentes(sorteio).catch((erro) => console.error('Erro no envio dos resultados:', erro)));

  api.post('/sorteios/:id/sortear', autenticado, async (req, res) => {
    const sorteio = await transacao(async (q) => {
      const s = await buscar(q, req.params.id, true);
      exigirResponsavel(s, req.email);
      exigirAberto(s);
      const ids = (await q('SELECT id FROM participantes WHERE sorteio_id = $1', [s.id])).map((p) => p.id);
      if (ids.length < 3) throw new ErroApi(409, 'São necessários pelo menos 3 participantes.');
      for (const { id, tirou } of sortear(ids)) {
        await q("UPDATE participantes SET tirou_id = $1, envio = 'pendente' WHERE id = $2", [tirou, id]);
      }
      await q(`UPDATE sorteios SET status = 'sorteado', sorteado_em = now(), enviando_ate = ${RESERVA} WHERE id = $1`, [s.id]);
      return s;
    });
    enviarEmSegundoPlano(sorteio);
    res.json(await detalhes(sorteio.id, req.email));
  });

  api.post('/sorteios/:id/reenviar', autenticado, async (req, res) => {
    const sorteio = await transacao(async (q) => {
      const s = await buscar(q, req.params.id, true);
      exigirResponsavel(s, req.email);
      if (s.status !== 'sorteado') throw new ErroApi(409, 'Este sorteio ainda não foi feito.');
      if (s.enviando) return null;
      await q("UPDATE participantes SET envio = 'pendente' WHERE sorteio_id = $1 AND envio = 'falhou'", [s.id]);
      await q(`UPDATE sorteios SET enviando_ate = ${RESERVA} WHERE id = $1`, [s.id]);
      return s;
    });
    if (sorteio) enviarEmSegundoPlano(sorteio);
    res.json(await detalhes(req.params.id, req.email));
  });

  api.use((req, res, next) => next(new ErroApi(404, 'Endereço não encontrado.')));
  api.use((erro, req, res, next) => {
    const status = erro.status || 500;
    if (!(erro instanceof ErroApi) && status >= 500) console.error(erro);
    res.status(status).json({
      erro: erro instanceof ErroApi ? erro.message : status < 500 ? 'Pedido inválido.' : 'Algo deu errado. Tente de novo.',
    });
  });

  app.use('/api', api);
  app.get(['/', '/criar', '/entrar', '/codigo', '/s/:id'], (req, res) => res.type('html').send(pagina));
  app.use((req, res) => res.redirect('/'));
  return app;
}

module.exports = { criarApp };
