// Servidor para rodar no PC, com um Postgres embutido gravado em backend/data/.
const os = require('os');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });

const express = require('express');
const { bancoLocal } = require('./src/bancoLocal');
const { criarCarteiro } = require('./src/email');
const { criarApp } = require('./src/app');

const porta = Number(process.env.PORT) || 3000;
const baseUrl = `http://localhost:${porta}`;

const app = express();
app.use(express.static(path.join(__dirname, '..', 'public')));
criarApp(app, {
  db: bancoLocal(process.env.PASTA_BANCO || path.join(__dirname, 'data', 'postgres')),
  carteiro: criarCarteiro({
    modo: process.env.EMAIL_MODE || 'gmail',
    usuario: process.env.REMETENTE_EMAIL,
    senha: process.env.REMETENTE_SENHA,
  }),
  baseUrl,
  responsavelAdiciona: true,
});
app.listen(porta, () => {
  console.log(`Amigo Secreto rodando em ${baseUrl}`);
  for (const [nome, enderecos] of Object.entries(os.networkInterfaces())) {
    if (nome.startsWith('vEthernet')) continue; // redes virtuais do WSL e Hyper-V
    for (const { family, internal, address } of enderecos) {
      if (family === 'IPv4' && !internal) console.log(`Na mesma rede: http://${address}:${porta}`);
    }
  }
});
