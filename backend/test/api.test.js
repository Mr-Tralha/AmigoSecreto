const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { bancoLocal } = require('../src/bancoLocal');
const { bancoNeon } = require('../src/banco');
const { criarApp } = require('../src/app');
const { sortear } = require('../src/sorteio');
const { htmlResultado } = require('../src/modelos');
const { dividir, lerPagina, buscarPrevia, ipPublico } = require('../src/preferencias');

// TESTE_DATABASE_URL roda os mesmos testes pelo driver usado com o Neon (use um banco vazio).
const url = process.env.TESTE_DATABASE_URL;
let db, servidor, carteiro, base, codigos, resultados, falhar;

beforeEach(async () => {
  codigos = {};
  resultados = [];
  falhar = new Set();
  carteiro = {
    enviarCodigo: async ({ email, codigo }) => { codigos[email] = codigo; },
    enviarResultado: async (r) => {
      if (falhar.has(r.email)) throw new Error('caixa inexistente');
      resultados.push(r);
    },
  };
  db = url ? bancoNeon(url) : bancoLocal();
  await db.consultar('TRUNCATE sorteios, participantes, codigos, sessoes, limites');
  await subir();
});

async function subir(opcoes) {
  servidor?.close();
  const app = criarApp(express(), { db, carteiro, baseUrl: 'http://localhost', previa: async (u) => ({ titulo: `Título <b> ${new URL(u).pathname}`, imagem: 'https://img.com/a.jpg' }), ...opcoes });
  await new Promise((ok) => { servidor = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${servidor.address().port}/api`;
}
afterEach(async () => {
  servidor.closeAllConnections();
  servidor.close();
  await db.fechar();
});

async function chamar(metodo, rota, corpo, cookie) {
  const r = await fetch(base + rota, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(cookie && { cookie }) },
    body: corpo && JSON.stringify(corpo),
  });
  return { status: r.status, corpo: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
}

async function entrar(email) {
  await chamar('POST', '/codigo', { email });
  return (await chamar('POST', '/entrar', { email, codigo: codigos[email] })).cookie;
}

async function sorteioCom(...nomes) {
  const dono = await entrar('del@x.com');
  const { corpo } = await chamar('POST', '/sorteios', { nome: 'Família', seuNome: 'Del' }, dono);
  for (const nome of nomes) {
    const r = await chamar('POST', `/sorteios/${corpo.id}/participantes`, { nome }, await entrar(`${nome.toLowerCase()}@x.com`));
    assert.equal(r.status, 201);
  }
  return { id: corpo.id, dono };
}

async function esperarEnvio(id, cookie) {
  for (let i = 0; i < 100; i++) {
    const { corpo } = await chamar('GET', `/sorteios/${id}`, null, cookie);
    if (!corpo.enviando) return corpo;
    await new Promise((ok) => setTimeout(ok, 10));
  }
  throw new Error('envio não terminou');
}

test('sortear: ninguém tira a si mesmo e todos são tirados uma vez', () => {
  for (let n = 3; n <= 20; n++) {
    const ids = Array.from({ length: n }, (_, i) => i);
    const pares = sortear(ids);
    assert.ok(pares.every((p) => p.id !== p.tirou));
    assert.deepEqual(pares.map((p) => p.tirou).sort((a, b) => a - b), ids);
  }
});

test('fluxo completo: criar, participar, sortear e enviar', async () => {
  assert.deepEqual((await chamar('GET', '/sorteios')).corpo.abertos, []);
  const { id, dono } = await sorteioCom('Ana', 'Bia');
  const [aberto] = (await chamar('GET', '/sorteios', null, dono)).corpo.abertos;
  assert.equal(aberto.id, id);
  assert.equal(aberto.participantes, 3);

  const r = await chamar('POST', `/sorteios/${id}/sortear`, {}, dono);
  assert.equal(r.status, 200);
  assert.ok(['Ana', 'Bia'].includes(r.corpo.resultados[0].nome));
  assert.ok(r.corpo.participantes.every((p) => !('tirou_id' in p) && !('resultados' in p)));
  assert.deepEqual((await chamar('GET', `/sorteios/${id}`)).corpo.resultados, []);
  const fim = await esperarEnvio(id, dono);
  assert.ok(fim.participantes.every((p) => p.envio === 'enviado'));
  assert.deepEqual(resultados.map((x) => x.email).sort(), ['ana@x.com', 'bia@x.com', 'del@x.com']);
  assert.deepEqual(resultados.map((x) => x.tirou).sort(), ['Ana', 'Bia', 'Del']);
  const lista = (await chamar('GET', '/sorteios', null, dono)).corpo;
  assert.deepEqual([lista.abertos.length, lista.feitos.length], [0, 1]);

  assert.equal((await chamar('POST', `/sorteios/${id}/sortear`, {}, dono)).status, 409);
  assert.equal((await chamar('POST', `/sorteios/${id}/participantes`, { nome: 'Leo' }, await entrar('leo@x.com'))).status, 409);
});

test('sem validar o email não dá para criar nem participar', async () => {
  const { id } = await sorteioCom();
  assert.equal((await chamar('POST', '/sorteios', { nome: 'a', seuNome: 'b' })).status, 401);
  assert.equal((await chamar('POST', `/sorteios/${id}/participantes`, { nome: 'Ana' })).status, 401);
});

test('código: erra, bloqueia após 5 tentativas e só vale uma vez', async () => {
  await chamar('POST', '/codigo', { email: 'a@x.com' });
  const certo = codigos['a@x.com'];
  const errado = certo === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await chamar('POST', '/entrar', { email: 'a@x.com', codigo: errado })).status, 400);
  assert.equal((await chamar('POST', '/entrar', { email: 'a@x.com', codigo: certo })).status, 400);

  await entrar('b@x.com');
  assert.equal((await chamar('POST', '/entrar', { email: 'b@x.com', codigo: codigos['b@x.com'] })).status, 400);
});

test('limita pedidos de código por email', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await chamar('POST', '/codigo', { email: 'a@x.com' })).status, 200);
  assert.equal((await chamar('POST', '/codigo', { email: 'a@x.com' })).status, 429);
});

test('só a pessoa responsável sorteia, cancela e vê emails', async () => {
  const { id, dono } = await sorteioCom('Ana', 'Bia');
  const ana = await entrar('ana@x.com');
  assert.equal((await chamar('POST', `/sorteios/${id}/sortear`, {}, ana)).status, 403);
  assert.equal((await chamar('DELETE', `/sorteios/${id}`, null, ana)).status, 403);
  const vista = (await chamar('GET', `/sorteios/${id}`, null, ana)).corpo;
  assert.ok(!JSON.stringify(vista).includes('@'));
  const del = vista.participantes.find((p) => p.nome === 'Del');
  assert.equal((await chamar('DELETE', `/sorteios/${id}/participantes/${del.id}`, null, ana)).status, 403);
  assert.equal((await chamar('DELETE', `/sorteios/${id}`, null, dono)).status, 200);
  assert.equal((await chamar('GET', `/sorteios/${id}`)).status, 404);
});

test('cada pessoa só vê os próprios sorteios; com o link, só o básico', async () => {
  const { id, dono } = await sorteioCom('Ana', 'Bia');
  const ana = await entrar('ana@x.com');
  const leo = await entrar('leo@x.com');
  const listar = async (cookie) => {
    const { abertos, feitos } = (await chamar('GET', '/sorteios', null, cookie)).corpo;
    return [abertos.map((s) => s.id), feitos.map((s) => s.id)];
  };
  const conferir = async (dentro) => {
    for (const c of [dono, ana]) assert.deepEqual(await listar(c), dentro);
    for (const c of [undefined, leo]) {
      assert.deepEqual(await listar(c), [[], []]);
      const { corpo } = await chamar('GET', `/sorteios/${id}`, null, c);
      assert.equal(corpo.total, 3);
      assert.deepEqual(corpo.participantes, []);
      assert.ok(!/Ana|Bia|@/.test(JSON.stringify(corpo)));
    }
    assert.equal((await chamar('GET', `/sorteios/${id}`, null, ana)).corpo.participantes.length, 3);
  };
  await conferir([[id], []]);
  await chamar('POST', `/sorteios/${id}/sortear`, {}, dono);
  await esperarEnvio(id, dono);
  await conferir([[], [id]]);
});

test('mínimo de 3 pessoas, sem nome repetido nem email repetido sem querer', async () => {
  const { id, dono } = await sorteioCom('Ana');
  assert.equal((await chamar('POST', `/sorteios/${id}/sortear`, {}, dono)).status, 409);
  assert.equal((await chamar('POST', `/sorteios/${id}/participantes`, { nome: 'Outra' }, await entrar('ana@x.com'))).status, 409);
  assert.equal((await chamar('POST', `/sorteios/${id}/participantes`, { nome: 'ANA' }, await entrar('ana2@x.com'))).status, 409);
});

test('duas pessoas com o mesmo email: um resultado para cada, e só esse email vê os dois', async () => {
  const { id, dono } = await sorteioCom('Ana', 'Bia');
  const rota = `/sorteios/${id}/participantes`;
  const ana = await entrar('ana@x.com');
  assert.equal((await chamar('POST', rota, { nome: 'ana', outraPessoa: true }, ana)).status, 409);
  const { status, corpo } = await chamar('POST', rota, { nome: 'Pedro', preferencias: 'Lego', outraPessoa: true }, ana);
  assert.equal(status, 201);
  assert.deepEqual(corpo.participantes.filter((p) => p.eu).map((p) => p.nome), ['Ana', 'Pedro']);
  const pedro = corpo.participantes.find((p) => p.nome === 'Pedro');
  assert.equal((await chamar('PUT', `${rota}/${pedro.id}/preferencias`, { preferencias: 'Bola' }, ana)).status, 200);

  await chamar('POST', `/sorteios/${id}/sortear`, {}, dono);
  await esperarEnvio(id, dono);
  assert.equal(resultados.length, 4);
  const enviados = resultados.filter((r) => r.email === 'ana@x.com').map((r) => [r.nome, r.tirou]).sort();
  assert.deepEqual(enviados.map(([nome]) => nome), ['Ana', 'Pedro']);
  const vistos = (await chamar('GET', `/sorteios/${id}`, null, ana)).corpo.resultados;
  assert.deepEqual(vistos.map((r) => [r.de, r.nome]).sort(), enviados);
  const daBia = (await chamar('GET', `/sorteios/${id}`, null, await entrar('bia@x.com'))).corpo.resultados;
  assert.deepEqual(daBia.map((r) => r.de), ['Bia']);
});

test('email que falha aparece e pode ser reenviado sem mudar o sorteio nem repetir os outros', async () => {
  const { id, dono } = await sorteioCom('Ana', 'Bia');
  falhar.add('ana@x.com');
  await chamar('POST', `/sorteios/${id}/sortear`, {}, dono);
  const antes = await esperarEnvio(id, dono);
  assert.equal(antes.participantes.find((p) => p.nome === 'Ana').envio, 'falhou');
  assert.equal(resultados.length, 2);

  falhar.clear();
  await chamar('POST', `/sorteios/${id}/reenviar`, {}, dono);
  const depois = await esperarEnvio(id, dono);
  assert.ok(depois.participantes.every((p) => p.envio === 'enviado'));
  assert.equal(resultados.length, 3);
  assert.deepEqual(resultados.map((x) => x.tirou).sort(), ['Ana', 'Bia', 'Del']);
});

test('nomes são escapados no HTML do email', () => {
  const html = htmlResultado({ nome: '<b>x</b>', tirou: '$& {nome}', sorteioNome: 's', sorteioId: 'i', link: 'l' });
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;') && html.includes('$&amp; {nome}'));
});

test('envio interrompido pode ser retomado depois que a reserva vence', async () => {
  const { id, dono } = await sorteioCom('Ana', 'Bia');
  await chamar('POST', `/sorteios/${id}/sortear`, {}, dono);
  await esperarEnvio(id, dono);
  resultados = [];
  await db.consultar("UPDATE participantes SET envio = 'pendente' WHERE nome = 'Bia'");
  await db.consultar("UPDATE sorteios SET enviando_ate = now() + interval '1 minute'");
  await chamar('POST', `/sorteios/${id}/reenviar`, {}, dono);
  assert.equal(resultados.length, 0);
  await db.consultar("UPDATE sorteios SET enviando_ate = now() - interval '1 second'");
  await chamar('POST', `/sorteios/${id}/reenviar`, {}, dono);
  await esperarEnvio(id, dono);
  assert.deepEqual(resultados.map((r) => r.nome), ['Bia']);
});

test('cliques simultâneos em sortear fazem um sorteio só', async () => {
  const { id, dono } = await sorteioCom('Ana', 'Bia');
  const r = await Promise.all([1, 2, 3].map(() => chamar('POST', `/sorteios/${id}/sortear`, {}, dono)));
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409, 409]);
  await esperarEnvio(id, dono);
  assert.equal(resultados.length, 3);
});

test('entradas estranhas viram erro do pedido, não do servidor', async () => {
  const dono = await entrar('del@x.com');
  assert.equal((await chamar('GET', '/sorteios/%00')).status, 404);
  assert.equal((await chamar('POST', '/codigo', { email: 'a\u0000@x.com' })).status, 400);
  assert.equal((await chamar('POST', '/sorteios', { nome: 'a\u0000b', seuNome: 'Del' }, dono)).status, 201);
});

test('modo local: quem organiza adiciona as pessoas; publicado, não', async () => {
  const { id, dono } = await sorteioCom();
  const rota = `/sorteios/${id}/participantes`;
  assert.equal((await chamar('POST', rota, { nome: 'Ana', email: 'ana@x.com' }, dono)).status, 403);

  await subir({ responsavelAdiciona: true });
  assert.equal((await chamar('POST', rota, { nome: 'Ana', email: 'ana@x.com' }, dono)).status, 201);
  assert.equal((await chamar('POST', rota, { nome: 'Outra', email: 'ANA@x.com' }, dono)).status, 409);
  assert.equal((await chamar('POST', rota, { nome: 'Leo', email: 'leo@x.com' }, await entrar('bia@x.com'))).status, 403);
  assert.equal((await chamar('POST', rota, { nome: 'Bia', email: 'bia@x.com' }, dono)).status, 201);
  assert.equal((await chamar('POST', `/sorteios/${id}/sortear`, {}, dono)).status, 200);
  await esperarEnvio(id, dono);
  assert.deepEqual(resultados.map((r) => r.email).sort(), ['ana@x.com', 'bia@x.com', 'del@x.com']);
});

test('preferências: só a pessoa, quem organiza e quem tirou veem, no site e no email', async () => {
  const dono = await entrar('del@x.com');
  const { corpo } = await chamar('POST', '/sorteios', { nome: 'F', seuNome: 'Del', preferencias: 'Crush' }, dono);
  const rota = `/sorteios/${corpo.id}/participantes`;
  const ana = await entrar('ana@x.com');
  const bia = await entrar('bia@x.com');
  await chamar('POST', rota, { nome: 'Ana', preferencias: 'Gosto <disto>:\nhttps://loja.com/x?a=1&b=2.' }, ana);
  await chamar('POST', rota, { nome: 'Bia', preferencias: ' ' }, bia);
  assert.equal((await chamar('POST', rota, { nome: 'Leo', preferencias: 'x'.repeat(1001) }, await entrar('leo@x.com'))).status, 400);

  const ver = async (cookie) => (await chamar('GET', `/sorteios/${corpo.id}`, null, cookie)).corpo;
  assert.ok(!JSON.stringify(await ver()).includes('Crush'));
  assert.deepEqual((await ver(bia)).participantes.map((p) => p.preferencias), [undefined, undefined, null]);
  const [, pAna, pBia] = (await ver(dono)).participantes;
  assert.equal(pAna.preferencias.previas[0].url, 'https://loja.com/x?a=1&b=2');

  assert.equal((await chamar('PUT', `${rota}/${pAna.id}/preferencias`, { preferencias: 'mal' }, bia)).status, 403);
  assert.equal((await chamar('PUT', `${rota}/${pBia.id}/preferencias`, { preferencias: 'Kit Kat' }, dono)).status, 200);

  await chamar('POST', `/sorteios/${corpo.id}/sortear`, {}, dono);
  await esperarEnvio(corpo.id, dono);
  assert.equal(resultados.length, 3);
  const textos = { Del: 'Crush', Ana: 'Gosto <disto>:\nhttps://loja.com/x?a=1&b=2.', Bia: 'Kit Kat' };
  for (const r of resultados) {
    assert.equal(r.preferencias.texto, textos[r.tirou]);
    const { resultados: [tirei] } = await ver({ Del: dono, Ana: ana, Bia: bia }[r.nome]);
    assert.equal(tirei.nome, r.tirou);
    assert.equal(tirei.preferencias.texto, textos[r.tirou]);
  }
  const html = htmlResultado(resultados.find((r) => r.tirou === 'Ana'));
  assert.ok(html.includes('Gosto &lt;disto&gt;:<br>') && html.includes('href="https://loja.com/x?a=1&amp;b=2"'));
  assert.ok(html.includes('Título &lt;b&gt;') && html.includes('src="https://img.com/a.jpg"'));

  // Mudou depois do sorteio: quem tirou vê a versão nova.
  await chamar('PUT', `${rota}/${pAna.id}/preferencias`, { preferencias: 'Mudei' }, ana);
  const quem = resultados.find((r) => r.tirou === 'Ana').nome;
  assert.equal((await ver({ Del: dono, Bia: bia }[quem])).resultados[0].preferencias.texto, 'Mudei');
});

test('links no texto e leitura da página', () => {
  assert.deepEqual(dividir('só texto'), [{ texto: 'só texto' }]);
  assert.deepEqual(dividir('(www.a.com/x), fim'), [{ texto: '(' }, { texto: 'www.a.com/x', url: 'https://www.a.com/x' }, { texto: '), fim' }]);
  assert.ok(dividir('javascript:alert(1)').every((p) => !p.url));
  const url = new URL('https://loja.com/p/1');
  assert.deepEqual(lerPagina('<meta content="Caf&#233; &amp; cia" property="og:title"><meta property=\'og:image\' content="/f.jpg">', url), { titulo: 'Café & cia', imagem: 'https://loja.com/f.jpg' });
  assert.deepEqual(lerPagina('<title> Só título </title><meta property="og:image" content="javascript:1">', url), { titulo: 'Só título', imagem: null });
  assert.equal(lerPagina('nada', url), null);
});

test('prévia nunca abre endereços deste PC nem da rede', async () => {
  for (const ip of ['127.0.0.1', '10.1.1.1', '192.168.1.138', '172.24.176.1', '169.254.169.254', '0.0.0.0', '::1', '::ffff:127.0.0.1', 'fe80::1', 'fd00::1']) assert.equal(ipPublico(ip), false, ip);
  for (const ip of ['8.8.8.8', '2606:4700::1111']) assert.equal(ipPublico(ip), true, ip);
  const http = require('http');
  let visitas = 0;
  const alvo = http.createServer((req, res) => { visitas++; res.end('<title>x</title>'); });
  await new Promise((ok) => alvo.listen(0, ok));
  const { port } = alvo.address();
  for (const u of [`http://localhost:${port}/`, `http://127.0.0.1:${port}/`, 'http://localhost/', 'http://[::1]/', 'http://2130706433/', 'file:///c:/x']) assert.equal(await buscarPrevia(u), null, u);
  alvo.close();
  assert.equal(visitas, 0);
});
