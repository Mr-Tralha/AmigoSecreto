const tela = document.getElementById('tela');
const topo = document.getElementById('topo');
const aviso = document.getElementById('aviso');

// No PC (localhost) o link não abre para mais ninguém: quem organiza cadastra as pessoas.
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

let meuEmail = null;
let navegacao = 0; // muda a cada troca de tela; respostas antigas são descartadas
let relogioAviso;

// ---------- Base ----------

const ICONES = {
  presente: ['M4 8h16a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z', 'M12 8v13', 'M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7', 'M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5'],
  mais: ['M5 12h14', 'M12 5v14'],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  bilhete: ['M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z', 'M13 5v2', 'M13 17v2', 'M13 11v2'],
  enviar: ['M12 2v13', 'm16 6-4-4-4 4', 'M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8'],
  sortear: ['m18 14 4 4-4 4', 'm18 2 4 4-4 4', 'M2 18h1.973a4 4 0 0 0 3.300-1.700l5.454-8.600a4 4 0 0 1 3.300-1.700H22', 'M2 6h1.972a4 4 0 0 1 3.600 2.200', 'M22 18h-6.041a4 4 0 0 1-3.300-1.800l-.359-.450'],
  certo: ['M20 6 9 17l-5-5'],
};

function icone(nome) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const atributos = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
  for (const [k, v] of Object.entries(atributos)) svg.setAttribute(k, v);
  for (const d of ICONES[nome]) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

// Textos entram sempre como texto puro, nunca como HTML.
function el(tag, props = {}, ...filhos) {
  const no = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) no.addEventListener(k.slice(2), v);
    else if (k === 'class') no.className = v;
    else if (typeof v === 'boolean') no.toggleAttribute(k, v);
    else if (v != null) no.setAttribute(k, v);
  }
  no.append(...filhos.flat().filter((f) => f != null && f !== false));
  return no;
}

async function api(metodo, rota, corpo) {
  let resposta;
  try {
    resposta = await fetch(`/api${rota}`, {
      method: metodo,
      headers: corpo ? { 'Content-Type': 'application/json' } : {},
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch {
    throw new Error('Sem conexão. Confira a internet e tente de novo.');
  }
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    if (resposta.status === 401) { meuEmail = null; desenharTopo(); }
    throw Object.assign(new Error(dados.erro || 'Algo deu errado. Tente de novo.'), { status: resposta.status });
  }
  return dados;
}

function avisar(texto) {
  clearTimeout(relogioAviso);
  aviso.textContent = texto;
  relogioAviso = setTimeout(() => { aviso.textContent = ''; }, 5000);
}

function mostrar(titulo, larga, ...conteudo) {
  document.title = titulo ? `${titulo} | Amigo Secreto` : 'Amigo Secreto';
  tela.className = larga ? 'larga' : '';
  tela.replaceChildren(...conteudo.flat().filter(Boolean));
}

function ir(caminho, trocar = false) {
  history[trocar ? 'replaceState' : 'pushState'](null, '', caminho);
  return abrir(true);
}

// O que a pessoa estava fazendo quando pedimos o código. Fica na aba para
// sobreviver se o celular recarregar a página ao voltar do app de email.
const pendente = {
  ler() { try { return JSON.parse(sessionStorage.getItem('pendente')); } catch { return null; } },
  gravar(valor) { sessionStorage.setItem('pendente', JSON.stringify(valor)); },
  limpar() { sessionStorage.removeItem('pendente'); },
};

// ---------- Peças ----------

function desenharTopo() {
  topo.replaceChildren(
    el('a', { class: 'marca', href: '/' }, icone('presente'), 'Amigo Secreto'),
    meuEmail
      ? el('div', { class: 'conta' }, el('span', { title: meuEmail }, meuEmail), el('button', { class: 'link', type: 'button', onclick: sair }, 'Sair'))
      : el('a', { class: 'link marca', href: `/entrar?volta=${encodeURIComponent(location.pathname)}` }, 'Entrar')
  );
}

async function sair() {
  try {
    await api('POST', '/sair');
    meuEmail = null;
    await abrir();
  } catch (erro) { avisar(erro.message); }
}

const cabecalho = (titulo, texto) => el('div', { class: 'pilha' }, el('h1', {}, titulo), texto && el('p', {}, texto));

const campo = (rotulo, nome, props) =>
  el('div', { class: 'campo' }, el('label', { for: nome }, rotulo), el('input', { id: nome, name: nome, required: true, ...props }));

const campoPreferencias = (rotulo, id = 'preferencias', texto = '') =>
  el('div', { class: 'campo' }, el('label', { for: id }, rotulo),
    el('textarea', { id, name: 'preferencias', rows: 3, maxlength: 1000, placeholder: 'Escreva o que gosta ou cole links' }, texto));

const linkFora = (url, props, ...conteudo) => el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', ...props }, ...conteudo);

function verPreferencias({ partes, previas }) {
  return el('div', { class: 'preferencias' },
    el('p', {}, partes.map((p) => (p.url ? linkFora(p.url, {}, p.texto) : p.texto))),
    previas.map((v) => linkFora(v.url, { class: 'previa' },
      v.imagem && el('img', { src: v.imagem, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (evento) => evento.target.remove() }),
      el('span', {}, el('b', {}, v.titulo), el('small', {}, v.site)))));
}

function editarPreferencias(s, p, aoSalvar) {
  const form = formulario(
    [el('h2', { id: 'dialogo-titulo' }, p.eu && s.participantes.filter((x) => x.eu).length === 1 ? 'Suas preferências' : `Preferências de ${p.nome}`), campoPreferencias('Texto ou links', 'editar-preferencias', p.preferencias?.texto)],
    'Salvar',
    async ({ preferencias }) => {
      const novo = await api('PUT', `/sorteios/${s.id}/participantes/${p.id}/preferencias`, { preferencias });
      dialogo.close();
      aoSalvar(novo);
    });
  const dialogo = el('dialog', { 'aria-labelledby': 'dialogo-titulo' }, form,
    el('button', { class: 'botao leve', type: 'button', onclick: () => dialogo.close() }, 'Voltar'));
  dialogo.addEventListener('close', () => dialogo.remove());
  document.body.append(dialogo);
  dialogo.showModal();
}

const campoEmail = () =>
  meuEmail ? null : campo('Seu email', 'email', { type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: 254 });

function formulario(conteudo, textoBotao, aoEnviar) {
  const erro = el('p', { class: 'erro', role: 'alert' });
  const botao = el('button', { class: 'botao' }, textoBotao);
  const form = el('form', { class: 'pilha-campos' }, conteudo, erro, botao);
  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    erro.textContent = '';
    botao.disabled = true;
    try {
      await aoEnviar(Object.fromEntries(new FormData(form)));
    } catch (e) {
      erro.textContent = e.message;
    } finally {
      botao.disabled = false;
    }
  });
  return form;
}

function preencher(form, dados = {}) {
  for (const [nome, valor] of Object.entries(dados)) {
    const entrada = form.elements[nome];
    if (entrada?.type === 'checkbox') entrada.checked = Boolean(valor);
    else if (entrada) entrada.value = valor;
  }
}

function confirmar(titulo, texto, acao) {
  return new Promise((resolver) => {
    const dialogo = el('dialog', { 'aria-labelledby': 'dialogo-titulo' },
      el('form', { method: 'dialog' },
        el('h2', { id: 'dialogo-titulo' }, titulo),
        el('p', {}, texto),
        el('button', { class: 'botao', value: 'sim' }, acao),
        el('button', { class: 'botao leve', value: '' }, 'Voltar')));
    dialogo.addEventListener('close', () => { dialogo.remove(); resolver(dialogo.returnValue === 'sim'); });
    document.body.append(dialogo);
    dialogo.showModal();
  });
}

const contar = (n) => (n === 1 ? '1 participante' : `${n} participantes`);

const bilhete = (s) =>
  el('li', {}, el('a', { class: 'bilhete', href: `/s/${s.id}` },
    el('div', { class: 'dados' }, el('strong', {}, s.nome), el('span', {}, `por ${s.organizador}`), el('span', { class: 'quantos' }, contar(s.participantes))),
    el('div', { class: 'canhoto' }, 'Sorteio', el('b', {}, s.id))));

// ---------- Validação de email ----------

async function executar(acao) {
  if (acao.tipo === 'criar') {
    const sorteio = await api('POST', '/sorteios', acao.dados);
    await ir(`/s/${sorteio.id}`, true);
    avisar(LOCAL ? 'Sorteio criado. Agora adicione as pessoas.' : 'Sorteio criado. Agora mande o link para o grupo.');
  } else if (acao.tipo === 'participar') {
    await api('POST', `/sorteios/${acao.id}/participantes`, acao.dados);
    await ir(`/s/${acao.id}`, true);
    avisar('Pronto, você está no sorteio!');
  } else {
    await ir(acao.volta || '/', true);
  }
}

async function validarEFazer(email, acao) {
  if (meuEmail) return executar(acao);
  await api('POST', '/codigo', { email });
  pendente.gravar({ email: email.trim(), acao, origem: location.pathname + location.search });
  await ir('/codigo');
}

function telaCodigo() {
  const espera = pendente.ler();
  if (!espera?.email) return ir('/', true);

  const form = formulario(
    campo('Código de 6 números', 'codigo', { class: 'codigo', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 7, pattern: '\\s*\\d{3}\\s?\\d{3}\\s*', title: '6 números' }),
    'Confirmar',
    async ({ codigo }) => {
      meuEmail = (await api('POST', '/entrar', { email: espera.email, codigo })).email;
      try {
        await executar(espera.acao);
        pendente.limpar();
      } catch (erro) {
        // Email validado, mas a ação falhou (ex.: nome repetido): volta ao formulário preenchido.
        pendente.gravar({ rascunho: espera.acao.dados, origem: espera.origem });
        await ir(espera.origem, true);
        avisar(erro.message);
      }
    });

  const outro = el('button', { class: 'botao leve', type: 'button' }, 'Enviar outro código');
  outro.addEventListener('click', async () => {
    outro.disabled = true;
    try {
      await api('POST', '/codigo', { email: espera.email });
      avisar('Enviamos um novo código. O anterior não vale mais.');
    } catch (erro) { avisar(erro.message); }
    setTimeout(() => { outro.disabled = false; }, 20000);
  });

  mostrar('Digite o código', false,
    cabecalho('Digite o código', `Enviamos 6 números para ${espera.email}. O código vale por 10 minutos. Se não achar, olhe no spam.`),
    el('div', { class: 'pilha' }, form, outro, el('a', { class: 'botao leve', href: espera.origem }, 'Corrigir o email')));
  form.elements.codigo.focus();
}

function telaEntrar() {
  const pedido = new URLSearchParams(location.search).get('volta') || '/';
  const volta = /^\/(criar|s\/[A-Za-z0-9]+)?$/.test(pedido) ? pedido : '/';
  if (meuEmail) return ir(volta, true);
  mostrar('Entrar', false,
    cabecalho('Entrar', 'Use o email que você cadastrou no sorteio. Não precisa de senha.'),
    formulario(campoEmail(), 'Validar email', ({ email }) => validarEFazer(email, { tipo: 'entrar', volta })));
}

function usarRascunho(form) {
  const espera = pendente.ler();
  if (espera?.origem !== location.pathname) return;
  preencher(form, espera.rascunho || { ...espera.acao?.dados, email: espera.email });
}

// ---------- Telas ----------

async function telaInicio(vez) {
  const { abertos, feitos } = await api('GET', '/sorteios');
  if (vez !== navegacao) return;
  const botaoCriar = () => el('a', { class: 'botao', href: '/criar' }, icone('mais'), 'Criar sorteio');

  const temAlgum = abertos.length + feitos.length > 0;
  const porId = formulario(
    [el('h2', {}, 'Recebeu um ID?'), campo('ID do sorteio', 'id', { maxlength: 12, autocomplete: 'off', autocapitalize: 'characters', pattern: '\\s*[A-Za-z0-9]+\\s*', title: 'Só letras e números' })],
    'Abrir sorteio',
    ({ id }) => ir(`/s/${id.trim().toUpperCase()}`));

  mostrar('', true,
    el('div', { class: 'pilha chamada' },
      el('h1', {}, 'Quem você vai tirar este ano?'),
      el('p', {}, LOCAL ? 'Crie o sorteio e adicione o nome e o email de cada pessoa. O resultado chega por email.' : 'Crie um sorteio e mande o link para o grupo. O resultado chega por email.'),
      temAlgum && botaoCriar()),
    el('div', { class: 'pilha-campos' },
      !temAlgum && el('section', { class: 'vazio' }, icone('bilhete'),
        el('h2', {}, meuEmail ? 'Você não está em nenhum sorteio' : 'Entre para ver seus sorteios'),
        el('p', { class: 'discreto' }, meuEmail ? 'Crie o seu ou abra o link que você recebeu.' : 'Só aparecem aqui os sorteios que você organiza ou de que participa.'),
        !meuEmail && el('a', { class: 'botao', href: '/entrar' }, 'Entrar com meu email'),
        meuEmail ? botaoCriar() : el('a', { class: 'botao leve', href: '/criar' }, 'Criar sorteio')),
      abertos.length > 0 && el('section', { class: 'pilha' }, el('h2', {}, 'Seus sorteios abertos'), el('ul', { class: 'pilha' }, abertos.map(bilhete))),
      feitos.length > 0 && el('section', { class: 'pilha' }, el('h2', {}, 'Seus sorteios já feitos'), el('ul', { class: 'pilha' }, feitos.map(bilhete))),
      porId));
}

function telaCriar() {
  const form = formulario(
    [
      campo('Nome do sorteio', 'nome', { maxlength: 60, autocomplete: 'off', placeholder: 'Ex.: Família Silva' }),
      campo('Seu nome', 'seuNome', { maxlength: 40, autocomplete: 'name' }),
      campoPreferencias('Suas preferências (opcional)'),
      campoEmail(),
      el('label', { class: 'marcar' }, el('input', { type: 'checkbox', name: 'participar', checked: true }), 'Também vou participar'),
    ].filter(Boolean),
    meuEmail ? 'Criar sorteio' : 'Validar email',
    ({ email, nome, seuNome, preferencias, participar }) =>
      validarEFazer(email, { tipo: 'criar', dados: { nome, seuNome, preferencias, participar: Boolean(participar) } }));
  mostrar('Criar sorteio', false, cabecalho('Criar sorteio', 'Você será a pessoa responsável por sortear.'), form);
  usarRascunho(form);
}

async function compartilhar(s) {
  const url = `${location.origin}/s/${s.id}`;
  if (navigator.share) {
    try { return await navigator.share({ title: s.nome, text: `Entre no amigo secreto ${s.nome}:`, url }); }
    catch (erro) { if (erro.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(url);
    avisar('Link copiado.');
  } catch {
    avisar(url);
  }
}

const ENVIO = { pendente: 'Aguardando envio', enviado: 'Enviado', falhou: 'Não foi enviado' };

function listaPessoas(s, agir, aoSalvar) {
  const feito = s.status === 'sorteado';
  const varias = s.participantes.filter((p) => p.eu).length > 1;
  return el('ul', { class: 'pessoas' }, s.participantes.map((p) => {
    const falhou = p.envio === 'falhou';
    const detalhe = feito && p.envio ? (falhou ? `${ENVIO.falhou} para ${p.email}` : ENVIO[p.envio]) : p.email;
    const soEu = p.eu && !varias;
    const remover = () => agir(
      soEu ? 'Sair do sorteio?' : `Remover ${p.nome}?`,
      s.podeAdicionar ? 'Você pode adicionar de novo enquanto o sorteio estiver aberto.' : p.eu ? 'Dá para entrar de novo enquanto o sorteio estiver aberto.' : 'A pessoa pode entrar de novo pelo link enquanto o sorteio estiver aberto.',
      soEu ? 'Sair do sorteio' : 'Remover',
      () => api('DELETE', `/sorteios/${s.id}/participantes/${p.id}`));
    return el('li', {},
      el('div', {}, el('strong', {}, p.eu ? `${p.nome} (${varias ? 'seu email' : 'você'})` : p.nome), detalhe && el('small', { class: falhou ? 'falhou' : '' }, detalhe),
        p.preferencias && verPreferencias(p.preferencias),
        (s.souResponsavel || p.eu) && el('button', { class: 'link', type: 'button', 'aria-label': `${p.preferencias ? 'Editar' : 'Adicionar'} preferências de ${p.nome}`, onclick: () => editarPreferencias(s, p, aoSalvar) }, p.preferencias ? 'Editar preferências' : 'Adicionar preferências')),
      feito
        ? p.envio === 'enviado' && icone('certo')
        : (s.souResponsavel || p.eu) && el('button', { class: 'icone', type: 'button', 'aria-label': soEu ? 'Sair do sorteio' : `Remover ${p.nome}`, onclick: remover }, icone('x')));
  }));
}

async function telaSorteio(vez, id) {
  let s;
  try {
    s = await api('GET', `/sorteios/${encodeURIComponent(id)}`);
  } catch (erro) {
    if (erro.status !== 404) throw erro;
    if (vez !== navegacao) return;
    return mostrar('Sorteio não encontrado', false, cabecalho('Sorteio não encontrado', 'Confira o link. O sorteio também pode ter sido cancelado.'), el('a', { class: 'botao', href: '/' }, 'Ir para o início'));
  }
  if (vez === navegacao) desenharSorteio(s, vez);
}

function desenharSorteio(s, vez) {
  const feito = s.status === 'sorteado';
  const total = s.total;
  const varias = s.participantes.filter((p) => p.eu).length > 1; // mais de uma pessoa com o meu email
  const deDentro = s.souResponsavel || s.participo;

  const agir = async (titulo, texto, acao, fazer) => {
    if (!(await confirmar(titulo, texto, acao))) return;
    try {
      const novo = await fazer();
      if (vez === navegacao && novo?.id) desenharSorteio(novo, vez);
    } catch (erro) { avisar(erro.message); }
  };

  const faixa = el('div', { class: 'faixa' },
    el('div', {}, feito ? 'Sorteado' : 'Sorteio aberto', el('b', {}, s.id)),
    !feito && !LOCAL && el('button', { type: 'button', onclick: () => compartilhar(s) }, icone('enviar'), 'Enviar link'));

  const pessoas = el('section', { class: 'pilha' }, el('h2', {}, feito && s.souResponsavel ? 'Emails' : contar(total)),
    !deDentro ? el('p', { class: 'discreto' }, 'Os nomes aparecem só para quem participa.')
    : total ? listaPessoas(s, agir, (novo) => { if (vez === navegacao) desenharSorteio(novo, vez); }) : el('p', { class: 'discreto' }, 'Ninguém entrou ainda.'));

  if (feito) {
    const falta = s.participantes.some((p) => p.envio && p.envio !== 'enviado');
    const reenviar = async (evento) => {
      evento.currentTarget.disabled = true;
      try { desenharSorteio(await api('POST', `/sorteios/${s.id}/reenviar`), vez); }
      catch (erro) { avisar(erro.message); desenharSorteio(s, vez); }
    };
    let texto = 'Este sorteio já aconteceu.';
    if (varias) texto = 'Enviamos para o seu email um resultado para cada pessoa. Se não achar, olhe no spam ou veja aqui embaixo.';
    else if (s.participo) texto = 'O nome de quem você tirou foi enviado para o seu email. Se não achar, olhe no spam ou veja aqui embaixo.';
    if (s.souResponsavel) {
      texto = s.enviando ? 'Enviando os emails. Pode levar alguns segundos.'
        : falta ? 'Alguns emails não foram enviados. O resultado do sorteio continua o mesmo.'
        : 'Cada pessoa recebeu o nome e as preferências de quem tirou. Nem você vê o resultado dos outros.';
    }
    const meus = s.resultados.map((r) => el('details', { class: 'tirei' },
      el('summary', {}, varias ? `Ver quem ${r.de} tirou` : 'Ver quem eu tirei'),
      el('strong', {}, r.nome),
      r.preferencias ? verPreferencias(r.preferencias) : el('p', { class: 'discreto' }, 'Ainda não informou preferências.')));
    const entrar = !meuEmail && el('a', { class: 'botao', href: `/entrar?volta=/s/${s.id}` }, 'Entrar para ver quem você tirou');
    mostrar(s.nome, false, cabecalho(s.souResponsavel ? 'Sorteio feito!' : s.nome, texto), faixa, ...meus, entrar, pessoas,
      s.souResponsavel && falta && !s.enviando && el('button', { class: 'botao', type: 'button', onclick: reenviar }, 'Enviar de novo os que faltam'));
    if (s.enviando && s.souResponsavel) setTimeout(() => { if (vez === navegacao) telaSorteio(vez, s.id).catch((e) => avisar(e.message)); }, 1500);
    return;
  }

  const adicao = s.podeAdicionar && formulario(
    [el('h2', {}, 'Adicionar pessoa'), campo('Nome', 'nome', { maxlength: 40, autocomplete: 'off' }), campo('Email', 'email', { type: 'email', autocomplete: 'off', inputmode: 'email', maxlength: 254 }), campoPreferencias('Preferências (opcional)')],
    'Adicionar',
    async ({ nome, email, preferencias }) => {
      const repetido = s.participantes.find((p) => p.email === email.trim().toLowerCase());
      if (repetido && !(await confirmar('Usar o mesmo email?', `${repetido.nome} já usa este email. Os dois resultados vão chegar nele.`, 'Adicionar mesmo assim'))) return;
      const novo = await api('POST', `/sorteios/${s.id}/participantes`, { nome, email, preferencias, outraPessoa: Boolean(repetido) });
      if (vez !== navegacao) return;
      desenharSorteio(novo, vez);
      document.getElementById('nome').focus();
    });

  const outra = s.participo && !s.podeAdicionar && el('details', { class: 'tirei' },
    el('summary', {}, 'Adicionar outra pessoa com meu email'),
    formulario(
      [el('p', { class: 'discreto' }, 'Para quem não tem email, como uma criança. O resultado dela também chega no seu email.'), campo('Nome da pessoa', 'nome', { maxlength: 40, autocomplete: 'off' }), campoPreferencias('Preferências (opcional)')],
      'Adicionar',
      async ({ nome, preferencias }) => {
        const novo = await api('POST', `/sorteios/${s.id}/participantes`, { nome, preferencias, outraPessoa: true });
        if (vez !== navegacao) return;
        desenharSorteio(novo, vez);
        avisar(`${nome.trim()} está no sorteio.`);
      }));

  const entrada = !s.participo && !s.podeAdicionar && formulario(
    [el('h2', {}, 'Participar'), campo('Seu nome', 'nome', { maxlength: 40, autocomplete: 'name' }), campoPreferencias('Suas preferências (opcional)'), campoEmail()].filter(Boolean),
    meuEmail ? 'Entrar no sorteio' : 'Validar email e entrar',
    ({ nome, email, preferencias }) => validarEFazer(email, { tipo: 'participar', id: s.id, dados: { nome, preferencias } }));

  const acoes = s.souResponsavel && el('div', { class: 'pilha' },
    total < 3 && el('p', {}, `Para sortear, ${3 - total === 1 ? 'falta 1 pessoa' : `faltam ${3 - total} pessoas`}.`),
    el('button', {
      class: 'botao', type: 'button', disabled: total < 3,
      onclick: () => agir('Sortear agora?', `O resultado de cada uma das ${total} pessoas vai por email. Depois disso ninguém mais entra e não dá para refazer.`, 'Sortear e enviar', () => api('POST', `/sorteios/${s.id}/sortear`)),
    }, icone('sortear'), 'Sortear e enviar emails'),
    el('button', {
      class: 'botao leve', type: 'button',
      onclick: () => agir('Cancelar o sorteio?', 'Ele sai da lista e o link para de funcionar. Não dá para desfazer.', 'Cancelar sorteio', async () => {
        await api('DELETE', `/sorteios/${s.id}`);
        await ir('/', true);
        avisar('Sorteio cancelado.');
      }),
    }, 'Cancelar sorteio'));

  const texto = s.souResponsavel ? 'Você é a pessoa responsável.'
    : s.participo ? `Você está dentro. Quando ${s.organizador} sortear, ${varias ? 'os resultados chegam' : 'o resultado chega'} no seu email.`
    : `Organizado por ${s.organizador}`;
  mostrar(s.nome, false, cabecalho(s.nome, texto), faixa,
    s.souResponsavel ? [adicao, pessoas, outra, acoes, entrada] : [entrada, pessoas, outra]);
  if (entrada) usarRascunho(entrada);
}

// ---------- Rotas ----------

async function abrir(focar = false) {
  const vez = ++navegacao;
  desenharTopo();
  const caminho = location.pathname;
  try {
    if (caminho === '/criar') telaCriar();
    else if (caminho === '/entrar') await telaEntrar();
    else if (caminho === '/codigo') await telaCodigo();
    else if (caminho.startsWith('/s/')) await telaSorteio(vez, caminho.slice(3));
    else await telaInicio(vez);
  } catch (erro) {
    if (vez !== navegacao) return;
    mostrar('', false, cabecalho('Não deu para carregar', erro.message), el('button', { class: 'botao', type: 'button', onclick: () => abrir() }, 'Tentar de novo'));
  }
  if (focar && vez === navegacao) {
    scrollTo(0, 0);
    if (!tela.contains(document.activeElement)) tela.focus({ preventScroll: true });
  }
}

document.addEventListener('click', (evento) => {
  const link = evento.target.closest('a[href^="/"]');
  if (!link || evento.defaultPrevented || evento.button || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
  evento.preventDefault();
  ir(link.getAttribute('href'));
});
addEventListener('popstate', () => abrir(true));

try { meuEmail = (await api('GET', '/eu')).email; } catch { /* a tela mostra o erro ao carregar */ }
abrir();
