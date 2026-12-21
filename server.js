// Entrada usada pela Vercel. Para rodar no PC, veja backend/local.js.
const express = require('express');
const { waitUntil, attachDatabasePool } = require('@vercel/functions');
const { bancoNeon } = require('./backend/src/banco');
const { criarCarteiro } = require('./backend/src/email');
const { criarApp } = require('./backend/src/app');

const baseUrl = (process.env.BASE_URL || `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`).replace(/\/+$/, '');

module.exports = criarApp(express(), {
  db: bancoNeon(process.env.DATABASE_URL, attachDatabasePool),
  carteiro: criarCarteiro({
    modo: 'gmail',
    usuario: process.env.REMETENTE_EMAIL,
    senha: process.env.REMETENTE_SENHA,
    baseUrl,
  }),
  baseUrl,
  trustProxy: 1,
  segundoPlano: waitUntil,
});
