const fs = require('fs');
const path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const { TABELAS } = require('./banco');

// Sem pasta, o banco fica só na memória (usado nos testes).
function bancoLocal(pasta) {
  if (pasta && pasta !== 'memory://') fs.mkdirSync(path.dirname(pasta), { recursive: true });
  const pg = new PGlite(pasta);
  const pronto = pg.exec(TABELAS);
  return {
    async consultar(sql, params) { await pronto; return (await pg.query(sql, params)).rows; },
    async transacao(fn) {
      await pronto;
      return pg.transaction((tx) => fn(async (sql, params) => (await tx.query(sql, params)).rows));
    },
    fechar: () => pg.close(),
  };
}

module.exports = { bancoLocal };
