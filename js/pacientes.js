/**
 * Módulo Pacientes - Cadastro, busca e prontuário
 * Firestore: coleção pacientes, config/contadores
 * Depende de: firebase (inicializado em app.js), format.js (parseDataBr, escaparHtml, escaparAttr)
 */

(function () {
  function getDb() {
    return firebase.firestore();
  }

  function calcularIdade(dataStr) {
    if (!dataStr || !dataStr.trim()) return null;
    let iso = dataStr;
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(dataStr.trim())) {
      iso = parseDataBr(dataStr.trim());
      if (!iso) return null;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const [y, m, d] = iso.split('-').map(Number);
    const hoje = new Date();
    let idade = hoje.getFullYear() - y;
    const mDiff = hoje.getMonth() + 1 - m;
    const dDiff = hoje.getDate() - d;
    if (mDiff < 0 || (mDiff === 0 && dDiff < 0)) idade--;
    return idade >= 0 ? idade : null;
  }

  function formatarNumeroProntuario(num) {
    return String(num).padStart(6, '0');
  }

  async function gerarProximoNumeroProntuario() {
    const db = getDb();
    const refContador = db.collection('config').doc('contadores');
    return db.runTransaction(async (transaction) => {
      const snap = await transaction.get(refContador);
      const dados = snap.exists ? snap.data() : {};
      const proximo = (dados.proximoProntuario || 1);
      transaction.set(refContador, { proximoProntuario: proximo + 1 }, { merge: true });
      return proximo;
    });
  }

  let pacienteDatePicker = null;

  function initFlatpickrPacienteDataNasc() {
    const el = document.getElementById('pacienteDataNasc');
    if (!el || typeof flatpickr === 'undefined') return;
    try {
      if (pacienteDatePicker) {
        pacienteDatePicker.destroy();
        pacienteDatePicker = null;
      }
    } catch (_) { pacienteDatePicker = null; }
    const localePt = (typeof flatpickr !== 'undefined' && flatpickr.l10ns && flatpickr.l10ns.pt) ? flatpickr.l10ns.pt : undefined;
    pacienteDatePicker = flatpickr(el, {
      locale: localePt,
      dateFormat: 'Y-m-d',
      altInput: true,
      altFormat: 'd/m/Y',
      allowInput: false,
      maxDate: 'today'
    });
    pacienteDatePicker.config.onClose.push((_, dateStr) => {
      atualizarIdadePaciente(dateStr);
    });
    pacienteDatePicker.config.onChange.push((_, dateStr) => {
      atualizarIdadePaciente(dateStr);
    });
  }

  function atualizarIdadePaciente(dateStr) {
    const idadeEl = document.getElementById('pacienteIdade');
    if (!idadeEl) return;
    const dataStr = dateStr || (pacienteDatePicker?.input?.value || document.getElementById('pacienteDataNasc')?.value || '');
    const idade = calcularIdade(dataStr);
    if (idade !== null) {
      idadeEl.value = `${idade} ${idade === 1 ? 'ano' : 'anos'}`;
    } else {
      idadeEl.value = '';
    }
  }

  let cachePacientes = [];

  async function carregarPacientesParaBusca() {
    const resultadosEl = document.getElementById('pacienteBuscaResultados');
    const inputEl = document.getElementById('pacienteBuscaInput');
    if (!resultadosEl) return;
    if (inputEl) inputEl.value = '';
    try {
      resultadosEl.classList.add('hidden');
      resultadosEl.innerHTML = '';
      const snapshot = await getDb().collection('pacientes').get();
      cachePacientes = [];
      snapshot.forEach(doc => {
        cachePacientes.push({ id: doc.id, ...doc.data() });
      });
      cachePacientes.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
      filtrarPacientesNaBusca('');
    } catch (e) {
      console.warn('Erro ao carregar pacientes:', e);
      resultadosEl.classList.remove('hidden');
      resultadosEl.innerHTML = '<p class="paciente-busca-hint">Erro ao carregar. Tente novamente.</p>';
    }
  }

  function filtrarPacientesNaBusca(termo) {
    const resultadosEl = document.getElementById('pacienteBuscaResultados');
    if (!resultadosEl) return;
    if (!termo || !termo.trim()) {
      resultadosEl.classList.add('hidden');
      resultadosEl.innerHTML = '';
      return;
    }
    resultadosEl.classList.remove('hidden');
    const termoLower = termo.toLowerCase();
    const filtrados = cachePacientes.filter(p => {
      const nome = (p.nome || '').toLowerCase();
      return nome.includes(termoLower);
    });
    if (filtrados.length === 0) {
      resultadosEl.innerHTML = `<p class="paciente-busca-hint">Paciente não cadastrado.</p>`;
      return;
    }
    resultadosEl.innerHTML = filtrados.map(p => {
      const nome = escaparHtml(p.nome || 'Sem nome');
      const prontuario = p.numeroProntuario != null ? formatarNumeroProntuario(p.numeroProntuario) : (p.id || '');
      const prontuarioHtml = prontuario ? `<span class="paciente-item-prontuario">Pront. ${prontuario}</span>` : '';
      const extra = [p.telefone, p.email].filter(Boolean).join(' • ');
      const extraHtml = extra ? `<div class="paciente-item-extra">${escaparHtml(extra)}</div>` : '';
      return `<div class="paciente-item" data-id="${escaparAttr(p.id)}" data-nome="${escaparAttr(p.nome || '')}" role="button" tabindex="0">
        <div><span class="paciente-item-nome">${nome}</span>${prontuarioHtml ? ' ' + prontuarioHtml : ''}${extraHtml}</div>
      </div>`;
    }).join('');
  }

  function abrirModalCadastrarPaciente(dadosPreechidos) {
    const modal = document.getElementById('cadastrarPacienteModal');
    const form = document.getElementById('cadastrarPacienteForm');
    const msgBox = document.getElementById('cadastrarPacienteMsg');
    const idadeEl = document.getElementById('pacienteIdade');
    const dataNascEl = document.getElementById('pacienteDataNasc');
    const titulo = modal?.querySelector('.login-title');
    const btn = document.getElementById('cadastrarPacienteBtn');
    if (!modal || !form) return;
    document.getElementById('pacienteIdEdicao')?.remove();
    if (titulo) titulo.textContent = 'Cadastrar Novo Paciente';
    if (btn) btn.textContent = 'Cadastrar';
    if (pacienteDatePicker) { try { pacienteDatePicker.clear(); } catch (_) {} }
    form.reset();
    const chkNomeSocial = document.getElementById('pacienteNomeSocial');
    const wrapNomeSocial = document.getElementById('pacienteNomeSocialWrap');
    if (chkNomeSocial) chkNomeSocial.checked = false;
    if (wrapNomeSocial) wrapNomeSocial.classList.add('hidden');
    if (msgBox) {
      msgBox.classList.add('hidden');
      msgBox.textContent = '';
    }
    if (idadeEl) idadeEl.value = '';
    if (dataNascEl) dataNascEl.value = '';
    initFlatpickrPacienteDataNasc();
    if (dadosPreechidos) {
      const nomeEl = document.getElementById('pacienteNome');
      if (nomeEl && dadosPreechidos.nome) nomeEl.value = dadosPreechidos.nome;
    }
    modal.classList.remove('hidden');
    const nomeInput = document.getElementById('pacienteNome');
    if (nomeInput) nomeInput.focus();
  }

  function fecharCadastrarPacienteModal() {
    const modal = document.getElementById('cadastrarPacienteModal');
    if (modal) modal.classList.add('hidden');
  }

  async function obterPacientePorId(id) {
    if (!id) return null;
    try {
      const doc = await getDb().collection('pacientes').doc(id).get();
      if (!doc.exists) return null;
      return { id: doc.id, ...doc.data() };
    } catch (e) {
      console.warn('Erro ao obter paciente:', e);
      return null;
    }
  }

  function abrirModalEditarPaciente(paciente) {
    if (!paciente || !paciente.id) return;
    const modal = document.getElementById('cadastrarPacienteModal');
    const form = document.getElementById('cadastrarPacienteForm');
    const msgBox = document.getElementById('cadastrarPacienteMsg');
    const titulo = modal?.querySelector('.login-title');
    if (!modal || !form) return;
    if (titulo) titulo.textContent = 'Atualizar cadastro';
    const btn = document.getElementById('cadastrarPacienteBtn');
    if (btn) btn.textContent = 'Atualizar';
    form.reset();
    document.getElementById('pacienteIdHidden')?.remove();
    const hidden = document.createElement('input');
    hidden.type = 'hidden';
    hidden.id = hidden.name = 'pacienteIdEdicao';
    hidden.value = paciente.id;
    form.appendChild(hidden);
    if (msgBox) { msgBox.classList.add('hidden'); msgBox.textContent = ''; }
    document.getElementById('pacienteNome').value = paciente.nome || '';
    const sexoEl = document.getElementById('pacienteSexo');
    if (sexoEl) sexoEl.value = paciente.sexo || '';
    const chkNomeSocial = document.getElementById('pacienteNomeSocial');
    const wrapNomeSocial = document.getElementById('pacienteNomeSocialWrap');
    const hasNomeSocial = !!(paciente.nomeSocial || paciente.genero);
    if (chkNomeSocial) chkNomeSocial.checked = hasNomeSocial;
    if (wrapNomeSocial) wrapNomeSocial.classList.toggle('hidden', !hasNomeSocial);
    const nomeSocialEl = document.getElementById('pacienteNomeSocialInput');
    const generoEl = document.getElementById('pacienteGenero');
    if (nomeSocialEl) nomeSocialEl.value = paciente.nomeSocial || '';
    if (generoEl) generoEl.value = paciente.genero || '';
    document.getElementById('pacienteTelefone').value = paciente.telefone || '';
    document.getElementById('pacienteEmail').value = paciente.email || '';
    const dataISO = paciente.dataNascimento || '';
    const dataBr = dataISO && /^\d{4}-\d{2}-\d{2}$/.test(dataISO)
      ? dataISO.split('-').reverse().join('/')
      : '';
    if (pacienteDatePicker) { try { pacienteDatePicker.destroy(); } catch (_) {} }
    pacienteDatePicker = null;
    const dataEl = document.getElementById('pacienteDataNasc');
    if (dataEl) dataEl.value = '';
    initFlatpickrPacienteDataNasc();
    if (dataISO) {
      try { pacienteDatePicker?.setDate(dataISO, false); } catch (_) {}
      atualizarIdadePaciente(dataISO);
    }
    modal.classList.remove('hidden');
    document.getElementById('pacienteNome')?.focus();
  }

  // Expor funções globalmente para app.js
  window.calcularIdade = calcularIdade;
  window.formatarNumeroProntuario = formatarNumeroProntuario;
  window.gerarProximoNumeroProntuario = gerarProximoNumeroProntuario;
  window.initFlatpickrPacienteDataNasc = initFlatpickrPacienteDataNasc;
  window.atualizarIdadePaciente = atualizarIdadePaciente;
  window.carregarPacientesParaBusca = carregarPacientesParaBusca;
  window.filtrarPacientesNaBusca = filtrarPacientesNaBusca;
  window.abrirModalCadastrarPaciente = abrirModalCadastrarPaciente;
  window.fecharCadastrarPacienteModal = fecharCadastrarPacienteModal;
  window.obterPacientePorId = obterPacientePorId;
  window.abrirModalEditarPaciente = abrirModalEditarPaciente;

  async function carregarAtendimentosParaBusca() {
    const resultadosEl = document.getElementById('atendimentoBuscaResultados');
    const inputEl = document.getElementById('atendimentoBuscaInput');
    if (!resultadosEl) return;
    if (inputEl) inputEl.value = '';
    const listaWrap = document.getElementById('atendimentoListaWrap');
    if (listaWrap) { listaWrap.classList.add('hidden'); const l = document.getElementById('atendimentoLista'); if (l) l.innerHTML = ''; }
    try {
      resultadosEl.classList.add('hidden');
      resultadosEl.innerHTML = '';
      const snapshot = await getDb().collection('pacientes').get();
      cachePacientes = [];
      snapshot.forEach(doc => cachePacientes.push({ id: doc.id, ...doc.data() }));
      cachePacientes.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
      filtrarAtendimentosNaBusca('');
    } catch (e) {
      console.warn('Erro ao carregar:', e);
      resultadosEl.classList.remove('hidden');
      resultadosEl.innerHTML = '<p class="paciente-busca-hint">Erro ao carregar. Tente novamente.</p>';
    }
  }

  function filtrarAtendimentosNaBusca(termo) {
    const resultadosEl = document.getElementById('atendimentoBuscaResultados');
    if (!resultadosEl) return;
    if (!termo || !termo.trim()) {
      resultadosEl.classList.add('hidden');
      resultadosEl.innerHTML = '';
      return;
    }
    resultadosEl.classList.remove('hidden');
    const termoLower = termo.toLowerCase();
    const filtrados = cachePacientes.filter(p => (p.nome || '').toLowerCase().includes(termoLower));
    if (filtrados.length === 0) {
      resultadosEl.innerHTML = '<p class="paciente-busca-hint">Paciente não cadastrado.</p>';
      return;
    }
    resultadosEl.innerHTML = filtrados.map(p => {
      const nome = escaparHtml(p.nome || 'Sem nome');
      const prontuario = p.numeroProntuario != null ? formatarNumeroProntuario(p.numeroProntuario) : (p.id || '');
      const prontuarioHtml = prontuario ? `<span class="paciente-item-prontuario">Pront. ${prontuario}</span>` : '';
      const extra = [p.telefone, p.email].filter(Boolean).join(' • ');
      const extraHtml = extra ? `<div class="paciente-item-extra">${escaparHtml(extra)}</div>` : '';
      return `<div class="paciente-item paciente-item-atendimento" data-id="${escaparAttr(p.id)}" data-nome="${escaparAttr(p.nome || '')}" role="button" tabindex="0">
        <div><span class="paciente-item-nome">${nome}</span>${prontuarioHtml ? ' ' + prontuarioHtml : ''}${extraHtml}</div>
      </div>`;
    }).join('');
  }

  async function carregarCirurgiasParaBusca() {
    const resultadosEl = document.getElementById('cirurgiaBuscaResultados');
    const inputEl = document.getElementById('cirurgiaBuscaInput');
    if (!resultadosEl) return;
    if (inputEl) inputEl.value = '';
    const listaWrap = document.getElementById('cirurgiaListaWrap');
    if (listaWrap) { listaWrap.classList.add('hidden'); const l = document.getElementById('cirurgiaLista'); if (l) l.innerHTML = ''; }
    try {
      resultadosEl.classList.add('hidden');
      resultadosEl.innerHTML = '';
      const snapshot = await getDb().collection('pacientes').get();
      cachePacientes = [];
      snapshot.forEach(doc => cachePacientes.push({ id: doc.id, ...doc.data() }));
      cachePacientes.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
      filtrarCirurgiasNaBusca('');
    } catch (e) {
      console.warn('Erro ao carregar:', e);
      resultadosEl.classList.remove('hidden');
      resultadosEl.innerHTML = '<p class="paciente-busca-hint">Erro ao carregar. Tente novamente.</p>';
    }
  }

  function filtrarCirurgiasNaBusca(termo) {
    const resultadosEl = document.getElementById('cirurgiaBuscaResultados');
    if (!resultadosEl) return;
    if (!termo || !termo.trim()) {
      resultadosEl.classList.add('hidden');
      resultadosEl.innerHTML = '';
      return;
    }
    resultadosEl.classList.remove('hidden');
    const termoLower = termo.toLowerCase();
    const filtrados = cachePacientes.filter(p => (p.nome || '').toLowerCase().includes(termoLower));
    if (filtrados.length === 0) {
      resultadosEl.innerHTML = '<p class="paciente-busca-hint">Paciente não cadastrado.</p>';
      return;
    }
    resultadosEl.innerHTML = filtrados.map(p => {
      const nome = escaparHtml(p.nome || 'Sem nome');
      const prontuario = p.numeroProntuario != null ? formatarNumeroProntuario(p.numeroProntuario) : (p.id || '');
      const prontuarioHtml = prontuario ? `<span class="paciente-item-prontuario">Pront. ${prontuario}</span>` : '';
      const extra = [p.telefone, p.email].filter(Boolean).join(' • ');
      const extraHtml = extra ? `<div class="paciente-item-extra">${escaparHtml(extra)}</div>` : '';
      return `<div class="paciente-item paciente-item-cirurgia" data-id="${escaparAttr(p.id)}" data-nome="${escaparAttr(p.nome || '')}" role="button" tabindex="0">
        <div><span class="paciente-item-nome">${nome}</span>${prontuarioHtml ? ' ' + prontuarioHtml : ''}${extraHtml}</div>
      </div>`;
    }).join('');
  }

  let cacheSolicitarCirurgia = [];

  async function carregarSolicitarCirurgiaParaBusca() {
    const resultadosEl = document.getElementById('solicitarCirurgiaBuscaResultados');
    const inputEl = document.getElementById('solicitarCirurgiaBuscaInput');
    if (!resultadosEl) return;
    if (inputEl) inputEl.value = '';
    try {
      resultadosEl.classList.add('hidden');
      resultadosEl.innerHTML = '';
      const snapshot = await getDb().collection('pacientes').get();
      cacheSolicitarCirurgia = [];
      snapshot.forEach(doc => cacheSolicitarCirurgia.push({ id: doc.id, ...doc.data() }));
      cacheSolicitarCirurgia.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
      filtrarSolicitarCirurgiaNaBusca('');
    } catch (e) {
      console.warn('Erro ao carregar:', e);
      resultadosEl.classList.remove('hidden');
      resultadosEl.innerHTML = '<p class="paciente-busca-hint">Erro ao carregar. Tente novamente.</p>';
    }
  }

  function filtrarSolicitarCirurgiaNaBusca(termo) {
    const resultadosEl = document.getElementById('solicitarCirurgiaBuscaResultados');
    if (!resultadosEl) return;
    if (!termo || !termo.trim()) {
      resultadosEl.classList.add('hidden');
      resultadosEl.innerHTML = '';
      return;
    }
    resultadosEl.classList.remove('hidden');
    const termoLower = termo.toLowerCase();
    const filtrados = cacheSolicitarCirurgia.filter(p => (p.nome || '').toLowerCase().includes(termoLower));
    if (filtrados.length === 0) {
      resultadosEl.innerHTML = '<p class="paciente-busca-hint">Paciente não cadastrado.</p>';
      return;
    }
    resultadosEl.innerHTML = filtrados.map(p => {
      const nome = escaparHtml(p.nome || 'Sem nome');
      const prontuario = p.numeroProntuario != null ? formatarNumeroProntuario(p.numeroProntuario) : (p.id || '');
      const prontuarioHtml = prontuario ? `<span class="paciente-item-prontuario">Pront. ${prontuario}</span>` : '';
      const extra = [p.telefone, p.email].filter(Boolean).join(' • ');
      const extraHtml = extra ? `<div class="paciente-item-extra">${escaparHtml(extra)}</div>` : '';
      return `<div class="paciente-item paciente-item-solicitar-cirurgia" data-id="${escaparAttr(p.id)}" data-nome="${escaparAttr(p.nome || '')}" role="button" tabindex="0">
        <div><span class="paciente-item-nome">${nome}</span>${prontuarioHtml ? ' ' + prontuarioHtml : ''}${extraHtml}</div>
      </div>`;
    }).join('');
  }

  function formatarDataBrSolicitar(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '—';
    const [a, m, d] = iso.split('-');
    return d + '/' + m + '/' + a;
  }

  function labelSexoSolicitar(v) {
    if (!v) return '—';
    const map = { M: 'Masculino', F: 'Feminino' };
    return map[v] || '—';
  }

  async function carregarSolicitarCirurgiaPaciente(pacienteId) {
    const headerWrap = document.getElementById('solicitarCirurgiaHeaderWrap');
    const headerEl = document.getElementById('solicitarCirurgiaHeader');
    const semPacienteEl = document.getElementById('solicitarCirurgiaSemPaciente');
    if (!headerWrap || !headerEl) return;
    if (!pacienteId) {
      headerWrap.classList.add('hidden');
      if (semPacienteEl) semPacienteEl.classList.remove('hidden');
      return;
    }
    try {
      const p = await obterPacientePorId(pacienteId);
      if (!p) {
        headerWrap.classList.add('hidden');
        if (semPacienteEl) semPacienteEl.classList.remove('hidden');
        return;
      }
      const dataISO = p.dataNascimento || '';
      const idade = calcularIdade(dataISO);
      const idadeStr = idade !== null ? idade + ' ' + (idade === 1 ? 'ano' : 'anos') : '—';
      const prontStr = 'Pront. ' + formatarNumeroProntuario(p.numeroProntuario != null ? p.numeroProntuario : pacienteId);
      if (p.nomeSocial) {
        headerEl.innerHTML = `<div class="solicitar-cirurgia-nome-social">${escaparHtml(p.nomeSocial)}</div>
          <div class="solicitar-cirurgia-nome-registral">${escaparHtml(p.nome || '')}</div>
          <div class="solicitar-cirurgia-detalhes">${labelSexoSolicitar(p.sexo)} • ${formatarDataBrSolicitar(dataISO)} • ${idadeStr} • ${prontStr}</div>`;
      } else {
        headerEl.innerHTML = `<div class="solicitar-cirurgia-nome">${escaparHtml(p.nome || 'Sem nome')}</div>
          <div class="solicitar-cirurgia-detalhes">${labelSexoSolicitar(p.sexo)} • ${formatarDataBrSolicitar(dataISO)} • ${idadeStr} • ${prontStr}</div>`;
      }
      headerWrap.classList.remove('hidden');
      if (semPacienteEl) semPacienteEl.classList.add('hidden');
    } catch (e) {
      console.warn('Erro ao carregar paciente:', e);
      headerWrap.classList.add('hidden');
      if (semPacienteEl) semPacienteEl.classList.remove('hidden');
    }
  }

  window.carregarAtendimentosParaBusca = carregarAtendimentosParaBusca;
  window.filtrarAtendimentosNaBusca = filtrarAtendimentosNaBusca;
  window.carregarCirurgiasParaBusca = carregarCirurgiasParaBusca;
  window.filtrarCirurgiasNaBusca = filtrarCirurgiasNaBusca;
  window.carregarSolicitarCirurgiaParaBusca = carregarSolicitarCirurgiaParaBusca;
  window.filtrarSolicitarCirurgiaNaBusca = filtrarSolicitarCirurgiaNaBusca;
  window.carregarSolicitarCirurgiaPaciente = carregarSolicitarCirurgiaPaciente;
})();
