const nodemailer = require('nodemailer');
const { htmlCodigo, htmlResultado } = require('./modelos');

// Sem baseUrl (uso local), o email do resultado vai sem link para o site.
function criarCarteiro({ modo, usuario, senha, baseUrl }) {
  if (modo === 'console') {
    return {
      async enviarCodigo({ email, codigo }) {
        console.log(`[email simulado] código de ${email}: ${codigo}`);
      },
      // O par sorteado nunca vai para o log: quem organiza também participa.
      async enviarResultado({ email, sorteioId }) {
        console.log(`[email simulado] resultado do sorteio ${sorteioId} para ${email}`);
      },
    };
  }
  if (modo !== 'gmail') throw new Error(`EMAIL_MODE inválido: ${modo}. Use "gmail" ou "console".`);
  if (!usuario || !senha) {
    throw new Error('Preencha REMETENTE_EMAIL e REMETENTE_SENHA.');
  }

  const transporte = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 587,
    requireTLS: true,
    auth: { user: usuario, pass: senha },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });
  const enviar = (mensagem) => transporte.sendMail({ from: { name: 'Amigo Secreto', address: usuario }, ...mensagem });

  return {
    enviarCodigo: ({ email, codigo }) =>
      enviar({
        to: email,
        subject: `${codigo} é o seu código do Amigo Secreto`,
        text: `Seu código é ${codigo}. Ele vale por 10 minutos. Se você não pediu, ignore este email.`,
        html: htmlCodigo({ codigo }),
      }),
    enviarResultado: ({ email, nome, tirou, preferencias, sorteioNome, sorteioId }) => {
      const link = baseUrl && `${baseUrl}/s/${sorteioId}`;
      return enviar({
        to: email,
        subject: `${nome}, veja quem você tirou: ${sorteioNome}`,
        text: `Olá, ${nome}! No sorteio ${sorteioNome} (${sorteioId}) você tirou: ${tirou}.${preferencias ? `\n\nPreferências de ${tirou}:\n${preferencias.texto}\n\n` : ' '}Não conte para ninguém.${link ? ` ${link}` : ''}`,
        html: htmlResultado({ nome, tirou, preferencias, sorteioNome, sorteioId, link }),
      });
    },
  };
}

module.exports = { criarCarteiro };
