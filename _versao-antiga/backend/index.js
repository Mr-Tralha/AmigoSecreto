const express = require('express');
const bodyParser = require('body-parser');
const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(bodyParser.json());

require('dotenv').config();

const REMETENTE_EMAIL = process.env.REMETENTE_EMAIL;
const REMETENTE_SENHA = process.env.REMETENTE_SENHA;


// Configuração do Nodemailer
const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 587,
  secure: false,
  auth: {
    user: REMETENTE_EMAIL,
    pass: REMETENTE_SENHA,
  },
  tls:{
    rejectUnauthorized: false,
  }
});

// Função para carregar e personalizar o template de email
function carregarTemplateEmail(tiradorNome, sorteadoNome) {
  const templatePath = path.join(__dirname, 'email-template.html');
  let template = fs.readFileSync(templatePath, 'utf8');
  template = template.replace('{tiradorNome}', tiradorNome);
  template = template.replace('{sorteadoNome}', sorteadoNome);
  return template;
}

// Função para enviar email
async function enviarEmail(tirador, sorteado) {
  const htmlContent = carregarTemplateEmail(tirador.nome, sorteado.nome);

  try {
    await transporter.sendMail({
      from: `"Amigo Secreto" <${REMETENTE_EMAIL}>`,
      to: tirador.email,                  
      replyTo: REMETENTE_EMAIL, 
      subject: 'Seu Amigo Secreto',
      html: htmlContent,
    }).then(info => {
      console.log(info);
    }).catch(error => {
      console.log(error);
    })
    console.log(`Email enviado para ${tirador.email}`);
  } catch (error) {
    console.error(`Erro ao enviar email para ${tirador.email}:`, error);
  }
}

// Rota para sortear e enviar emails
app.post('/sortear', async (req, res) => {
  const { participantes } = req.body;

  if (participantes.length < 3) {
    return res.status(400).json({ error: 'Pelo menos 3 participantes são necessários.' });
  }

  // Embaralhar e criar a cadeia
  const shuffled = [...participantes].sort(() => Math.random() - 0.5);
  const resultados = shuffled.map((_, i, arr) => ({
    tirador: arr[i],
    sorteado: arr[(i + 1) % arr.length],
  }));

  console.log(resultados)

  // Enviar emails para cada participante
  for (const { tirador, sorteado } of resultados) {
    await enviarEmail(tirador, sorteado);
  }

  res.json({ message: 'Sorteio realizado e emails enviados com sucesso!', resultados });
});


app.get('/', (req, res) => res.send('Hello, world!'));

// Inicialização do servidor
app.listen(3000, () => {
  console.log('API rodando em http://localhost:3000');
  console.log(REMETENTE_EMAIL)
  console.log(REMETENTE_SENHA)
});
