const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { bancoLocal } = require('../src/bancoLocal');
const { bancoNeon } = require('../src/banco');
const { criarApp } = require('../src/app');
const { sortear } = require('../src/sorteio');
const { htmlResultado } = require('../src/modelos');

// TESTE_DATABASE_URL roda os mesmos testes pelo driver usado com o Neon (use um banco vazio).
const url = process.env.TESTE_DATABASE_URL;
let db, servidor, base, codigos, resultados, falhar;

beforeEach(async () => {
  codigos = {};
  resultados = [];
  falhar = new Set();
  const carteiro = {
    enviarCodigo: async ({ email, codigo }) => { codigos[email] = codigo; },
    enviarResultado: async (r) => {
      if (falhar.has(r.email)) throw new Error('caixa inexistente');
      resultados.push(r);
    },
  };
  db = url ? bancoNeon(url) : bancoLocal();
  await db.consultar('TRUNCATE sorteios, participantes, codigos, sessoes, limites');
  const app = criarApp(express(), { db, carteiro, baseUrl: 'http://localhost' });
  await new Promise((ok) => { servidor = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${servidor.address().port}/api`;
});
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
  const [aberto] = (await chamar('GET', '/sorteios')).corpo.abertos;
  assert.equal(aberto.id, id);
  assert.equal(aberto.participantes, 3);

  const r = await chamar('POST', `/sorteios/${id}/sortear`, {}, dono);
  assert.equal(r.status, 200);
  assert.ok(!JSON.stringify(r.corpo).includes('tirou'));
  const fim = await esperarEnvio(id, dono);
  assert.ok(fim.participantes.every((p) => p.envio === 'enviado'));
  assert.deepEqual(resultados.map((x) => x.email).sort(), ['ana@x.com', 'bia@x.com', 'del@x.com']);
  assert.deepEqual(resultados.map((x) => x.tirou).sort(), ['Ana', 'Bia', 'Del']);
  assert.deepEqual((await chamar('GET', '/sorteios')).corpo.abertos, []);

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

test('mínimo de 3 pessoas, sem email ou nome repetido', async () => {
  const { id, dono } = await sorteioCom('Ana');
  assert.equal((await chamar('POST', `/sorteios/${id}/sortear`, {}, dono)).status, 409);
  assert.equal((await chamar('POST', `/sorteios/${id}/participantes`, { nome: 'Outra' }, await entrar('ana@x.com'))).status, 409);
  assert.equal((await chamar('POST', `/sorteios/${id}/participantes`, { nome: 'ANA' }, await entrar('ana2@x.com'))).status, 409);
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
