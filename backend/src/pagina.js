// A página fica no código, e não em public/, para a Vercel sempre entregá-la
// pelo Express em qualquer endereço do site (/, /criar, /s/ID...).
module.exports = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#FFD6DE">
  <meta name="description" content="Crie um sorteio de amigo secreto, chame o grupo e cada pessoa recebe o resultado por email.">
  <title>Amigo Secreto</title>
  <link rel="icon" href="/icone.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&display=swap">
  <link rel="stylesheet" href="/estilo.css">
</head>
<body>
  <header class="topo" id="topo"></header>
  <main id="tela" tabindex="-1"></main>
  <div class="aviso" id="aviso" role="status" aria-live="polite"></div>
  <noscript>Ative o JavaScript para usar o Amigo Secreto.</noscript>
  <script type="module" src="/app.js"></script>
</body>
</html>
`;
