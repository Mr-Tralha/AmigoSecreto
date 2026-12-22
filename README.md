# Amigo Secreto

Site para criar sorteios de amigo secreto. Cada pessoa valida o email, entra no sorteio e recebe por email quem tirou.

## Rodar no PC

Precisa do Node 24.

1. `npm install`
2. Copie `backend/.env.example` para `backend/.env` e preencha a conta Gmail (com senha de app)
3. `npm start` e abra http://localhost:3000

Crie o sorteio, valide o seu email e adicione o nome e o email de cada pessoa. Quem estiver na mesma rede também pode entrar sozinho pelo endereço "Na mesma rede" que aparece no terminal. Cada participante pode ter preferências (texto ou links, com prévia), que vão no email e aparecem no site para quem tirou a pessoa.

Não precisa instalar banco: um Postgres embutido grava em `backend/data/`. Com `EMAIL_MODE=console` nada é enviado e os códigos aparecem no terminal. Testes: `npm test`.

## Pastas

- `server.js`: entrada usada pela Vercel
- `backend/`: API em Express; `backend/local.js` é a entrada usada no PC
- `public/`: CSS, JS e ícone do site
- `design/amigo-secreto.pen`: telas no Pencil
- `_versao-antiga/`: código de antes do refactor (não vai para a Vercel)

## Publicar em amigosecreto.hioku.com (opcional, para depois)

Publicado, cada pessoa entra pelo link e valida o próprio email. Quem já entrou pode adicionar outra pessoa com o mesmo email (uma criança, por exemplo); vai um email de resultado para cada uma.

1. **Neon:** o projeto já está criado em São Paulo (`neon.ts`). Copie a `DATABASE_URL` do `.env.local`, gerado por `neon env pull` (é a conexão "pooled"). As tabelas são criadas sozinhas no primeiro acesso.
2. **Vercel:** crie o projeto a partir desta pasta e cadastre em Settings > Environment Variables:
   - `DATABASE_URL`: a conexão do Neon
   - `REMETENTE_EMAIL` e `REMETENTE_SENHA`: os mesmos do `backend/.env`
   - `BASE_URL`: `https://amigosecreto.hioku.com`
3. **Domínio:** em Settings > Domains, adicione `amigosecreto.hioku.com` e crie no DNS do `hioku.com` o registro que a Vercel mostrar.

Variáveis novas só valem depois de um novo deploy. Nunca publique `backend/.env`, `.env.local` nem `credenciais/`.
