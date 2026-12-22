const { Pool } = require('pg');

const TABELAS = `
  CREATE TABLE IF NOT EXISTS sorteios (
    id TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    organizador_nome TEXT NOT NULL,
    organizador_email TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'sorteado', 'cancelado')),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    sorteado_em TIMESTAMPTZ,
    enviando_ate TIMESTAMPTZ
  );

  CREATE TABLE IF NOT EXISTS participantes (
    id SERIAL PRIMARY KEY,
    sorteio_id TEXT NOT NULL REFERENCES sorteios(id),
    nome TEXT NOT NULL,
    email TEXT NOT NULL,
    tirou_id INTEGER REFERENCES participantes(id),
    envio TEXT CHECK (envio IN ('pendente', 'enviado', 'falhou'))
  );
  ALTER TABLE participantes ADD COLUMN IF NOT EXISTS preferencias TEXT;
  ALTER TABLE participantes ADD COLUMN IF NOT EXISTS previas JSONB;
  -- Bancos antigos só aceitavam uma pessoa por email em cada sorteio.
  ALTER TABLE participantes DROP CONSTRAINT IF EXISTS participantes_sorteio_id_email_key;

  CREATE TABLE IF NOT EXISTS codigos (
    email TEXT PRIMARY KEY,
    hash TEXT NOT NULL,
    expira_em TIMESTAMPTZ NOT NULL,
    tentativas INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS sessoes (
    token_hash TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    expira_em TIMESTAMPTZ NOT NULL
  );

  CREATE TABLE IF NOT EXISTS limites (
    chave TEXT PRIMARY KEY,
    usos INTEGER NOT NULL,
    ate TIMESTAMPTZ NOT NULL
  );
`;

// Interface comum aos dois bancos: consultar(sql, params) devolve as linhas e
// transacao(fn) entrega a fn um "consultar" que roda dentro da transação.
function bancoNeon(url, aoCriarPool = () => {}) {
  if (!url) throw new Error('Falta a variável DATABASE_URL.');
  const pool = new Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 15000 });
  pool.on('error', (erro) => console.error('Conexão com o banco caiu:', erro.message));
  aoCriarPool(pool);

  async function emTransacao(fn) {
    const conexao = await pool.connect();
    let quebrada;
    try {
      await conexao.query('BEGIN');
      const resultado = await fn(async (sql, params) => (await conexao.query(sql, params)).rows);
      await conexao.query('COMMIT');
      return resultado;
    } catch (erro) {
      await conexao.query('ROLLBACK').catch((e) => { quebrada = e; });
      throw erro;
    } finally {
      conexao.release(quebrada);
    }
  }

  // Cria as tabelas no primeiro uso. A trava evita que duas instâncias criem juntas.
  let preparo;
  const preparar = () =>
    (preparo ??= emTransacao(async (consultar) => {
      await consultar('SELECT pg_advisory_xact_lock(74120251)');
      await consultar(TABELAS);
    }).catch((erro) => { preparo = undefined; throw erro; }));

  return {
    async consultar(sql, params) { await preparar(); return (await pool.query(sql, params)).rows; },
    async transacao(fn) { await preparar(); return emTransacao(fn); },
    fechar: () => pool.end(),
  };
}

module.exports = { bancoNeon, TABELAS };
