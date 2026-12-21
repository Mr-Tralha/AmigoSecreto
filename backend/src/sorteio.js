const { randomInt } = require('crypto');

// Embaralha (Fisher-Yates) e fecha uma roda: cada pessoa tira a seguinte.
// Assim ninguém tira a si mesmo e todo mundo é tirado exatamente uma vez.
function sortear(ids) {
  if (ids.length < 3) throw new Error('São necessários pelo menos 3 participantes.');
  const roda = [...ids];
  for (let i = roda.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [roda[i], roda[j]] = [roda[j], roda[i]];
  }
  return roda.map((id, i) => ({ id, tirou: roda[(i + 1) % roda.length] }));
}

// Sem 0/O, 1/I/L para o ID poder ser ditado ou digitado sem confusão.
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const gerarId = () => Array.from({ length: 6 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');

module.exports = { sortear, gerarId };
