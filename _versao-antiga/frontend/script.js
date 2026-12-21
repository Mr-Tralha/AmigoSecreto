const participantes = [];
const lista = document.getElementById('lista');
const nomeInput = document.getElementById('nome');
const emailInput = document.getElementById('email');
const addButton = document.getElementById('add');
const sortearBtn = document.getElementById('sortear');
const loader = document.getElementById('loader');

// Função para adicionar participante à lista
function adicionarParticipante() {
  const nome = nomeInput.value.trim();
  const email = emailInput.value.trim();

  if (!nome || !email) {
    alert('Nome e email são obrigatórios!');
    return;
  }

  participantes.push({ nome, email });
  renderLista();
  nomeInput.value = '';
  emailInput.value = '';
  nomeInput.focus(); // Focar novamente no campo "Nome"
  updateSortearBtn();
}

// Renderizar lista de participantes
function renderLista() {
  lista.innerHTML = participantes
    .map((p) => `<li>${p.nome} (${p.email})</li>`)
    .join('');
}

// Atualizar botão "Sortear"
function updateSortearBtn() {
  sortearBtn.disabled = participantes.length < 3;
}

// Capturar "Enter" no campo "Nome" para focar no campo "Email"
nomeInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    emailInput.focus();
    event.preventDefault();
  }
});

// Capturar "Enter" no campo "Email" para adicionar participante
emailInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    adicionarParticipante();
    event.preventDefault();
  }
});

// Adicionar participante ao clicar no botão "+"
addButton.addEventListener('click', adicionarParticipante);

// Evento no botão "Sortear"
sortearBtn.addEventListener('click', async () => {
  loader.classList.remove('hidden');
  sortearBtn.disabled = true;

  try {
    const response = await fetch('http://localhost:3000/sortear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ participantes }),
    });

    if (!response.ok) throw new Error('Erro no sorteio');

    const data = await response.json();

    console.log(participantes);

    // Atualizar o texto do botão após sucesso
    sortearBtn.textContent = 'Sorteado com sucesso!';
    sortearBtn.classList.add('success');

    alert('Sorteio realizado com sucesso! Confira o console.');
    console.log(data.resultados);

    // Esperar 5 segundos antes de reativar o botão
    setTimeout(() => {
      sortearBtn.disabled = false;
      sortearBtn.textContent = 'Sortear';
      sortearBtn.classList.remove('success');
    }, 5000);
  } catch (err) {
    alert('Erro ao realizar o sorteio.');
    console.error(err);
    sortearBtn.disabled = false; // Reativar o botão em caso de erro
  } finally {
    loader.classList.add('hidden');
  }
});

