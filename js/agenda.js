/**
 * Módulo Agenda - Atividades do consultório, visita hospitalar e cirurgias
 * Firestore: coleção agenda
 */

const TIPOS_AGENDA = [
  { id: 'consultorio', label: 'Consultório' },
  { id: 'hospitalar', label: 'Visita hospitalar' },
  { id: 'cirurgia', label: 'Cirurgia' },
  { id: 'parecer', label: 'Resposta de parecer' },
  { id: 'congresso', label: 'Congresso' },
  { id: 'palestra', label: 'Palestra' },
  { id: 'evento', label: 'Evento' },
  { id: 'curso', label: 'Curso' },
  { id: 'aula', label: 'Aula' },
  { id: 'pessoal', label: 'Pessoal' }
];

const LOCAIS_INICIAIS = ['BP', 'BP Mirante', 'Hospital São Cristóvão'];

function obterAgendaRef() {
  return firebase.firestore().collection('agenda');
}

/**
 * Lista itens da agenda do usuário (próximos 60 dias)
 */
async function listarAgenda(uid) {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const fim = new Date(hoje);
  fim.setDate(fim.getDate() + 60);

  const snapshot = await obterAgendaRef()
    .where('userId', '==', uid)
    .where('data', '>=', formatarDataFirestore(hoje))
    .where('data', '<=', formatarDataFirestore(fim))
    .orderBy('data')
    .orderBy('hora')
    .get();

  const itens = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  return filtrarEventosFuturos(itens);
}

/**
 * Filtra eventos que já ocorreram (data/hora no passado).
 * Mantém no banco, mas não exibe na tela.
 */
function filtrarEventosFuturos(itens) {
  const agora = new Date();
  const hojeStr = formatarDataFirestore(agora);
  const horaAtual = String(agora.getHours()).padStart(2, '0') + ':' + String(agora.getMinutes()).padStart(2, '0');
  return itens.filter(item => {
    const data = item.data || '';
    const hora = (item.hora || '00:00').substring(0, 5);
    if (data < hojeStr) return false;
    if (data === hojeStr && hora < horaAtual) return false;
    return true;
  });
}

/**
 * Agrupa itens por data, preservando ordem cronológica
 */
function agruparAgendaPorData(itens) {
  const grupos = {};
  itens.forEach(item => {
    const d = item.data || '';
    if (!grupos[d]) grupos[d] = [];
    grupos[d].push(item);
  });
  return Object.keys(grupos).sort().map(data => ({ data, itens: grupos[data] }));
}

/**
 * Formato YYYY-MM-DD para Firestore
 */
function formatarDataFirestore(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Gera array de datas para evento recorrente
 * @param {string} dataInicio - YYYY-MM-DD
 * @param {string} dataFim - YYYY-MM-DD
 * @param {string} frequencia - 'semanal' | 'quinzenal' | 'mensal'
 * @returns {string[]} Array de datas em YYYY-MM-DD
 */
function gerarDatasRecorrencia(dataInicio, dataFim, frequencia) {
  const datas = [];
  const inicio = new Date(dataInicio + 'T12:00:00');
  const fim = new Date(dataFim + 'T12:00:00');
  if (inicio > fim) return datas;

  const addDays = (d, n) => {
    const r = new Date(d);
    r.setDate(r.getDate() + n);
    return r;
  };

  const toYMD = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  let atual = new Date(inicio);

  if (frequencia === 'semanal') {
    while (atual <= fim) {
      datas.push(toYMD(atual));
      atual = addDays(atual, 7);
    }
  } else if (frequencia === 'quinzenal') {
    while (atual <= fim) {
      datas.push(toYMD(atual));
      atual = addDays(atual, 14);
    }
  } else if (frequencia === 'mensal') {
    const diaOrigem = inicio.getDate();
    while (atual <= fim) {
      datas.push(toYMD(atual));
      atual = new Date(atual.getFullYear(), atual.getMonth() + 1, 1);
      const ultimoDia = new Date(atual.getFullYear(), atual.getMonth() + 1, 0).getDate();
      atual.setDate(Math.min(diaOrigem, ultimoDia));
    }
  }

  return datas;
}

/**
 * Salva evento recorrente - cria uma entrada para cada data
 */
async function salvarAgendaRecorrente(dados, dataFim, frequencia, uid) {
  const datas = gerarDatasRecorrencia(dados.data, dataFim, frequencia);
  if (datas.length === 0) throw new Error('Nenhuma data gerada. Verifique a data de início e até quando.');
  if (datas.length > 200) throw new Error('Muitas ocorrências (máximo 200). Reduza o período.');

  const ref = obterAgendaRef();
  const grupoId = firebase.firestore().collection('_').doc().id;

  for (const data of datas) {
    const doc = {
      tipo: dados.tipo,
      titulo: (dados.titulo || '').trim(),
      data,
      hora: dados.hora || '08:00',
      local: (dados.local || '').trim() || null,
      pacienteNome: (dados.pacienteNome || '').trim() || null,
      observacoes: (dados.observacoes || '').trim() || null,
      userId: uid,
      recorrenciaGrupoId: grupoId,
      criadoEm: firebase.firestore.FieldValue.serverTimestamp(),
      atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
    };
    await ref.add(doc);
  }
  return datas.length;
}

/**
 * Salva ou atualiza item na agenda
 */
async function salvarAgenda(dados, uid) {
  const ref = obterAgendaRef();
  const doc = {
    tipo: dados.tipo,
    titulo: (dados.titulo || '').trim(),
    data: dados.data,
    hora: dados.hora || '08:00',
    local: (dados.local || '').trim() || null,
    pacienteNome: (dados.pacienteNome || '').trim() || null,
    observacoes: (dados.observacoes || '').trim() || null,
    userId: uid,
    atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
  };

  if (dados.id) {
    await ref.doc(dados.id).update(doc);
    return dados.id;
  }
  doc.criadoEm = firebase.firestore.FieldValue.serverTimestamp();
  const res = await ref.add(doc);
  return res.id;
}

/**
 * Exclui item da agenda
 */
async function excluirAgenda(id) {
  await obterAgendaRef().doc(id).delete();
}

/**
 * Busca um item da agenda por ID
 */
async function obterAgendaPorId(id) {
  const doc = await obterAgendaRef().doc(id).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() };
}

/**
 * Retorna label do tipo
 */
function labelTipo(tipoId) {
  return TIPOS_AGENDA.find(t => t.id === tipoId)?.label || tipoId;
}

/**
 * Obtém lista de locais (hospitais) do Firestore
 * Inicializa com BP, BP Mirante, Hospital São Cristóvão se o documento não existir
 */
async function listarLocais() {
  const ref = firebase.firestore().collection('config').doc('locais');
  const doc = await ref.get();
  let lista;
  if (doc.exists && Array.isArray(doc.data()?.lista)) {
    lista = doc.data().lista;
    const idx = lista.findIndex(l => (l || '').trim() === 'São Cristóvão');
    if (idx >= 0) {
      lista = [...lista];
      lista[idx] = 'Hospital São Cristóvão';
      await ref.set({ lista }, { merge: true });
    }
  } else {
    await ref.set({ lista: [...LOCAIS_INICIAIS] }, { merge: true });
    lista = [...LOCAIS_INICIAIS];
  }
  return lista;
}

/**
 * Lista itens da agenda do usuário para uma data específica (YYYY-MM-DD)
 */
async function listarAgendaPorData(uid, dataStr) {
  const snapshot = await obterAgendaRef()
    .where('userId', '==', uid)
    .where('data', '==', dataStr)
    .orderBy('hora')
    .get();

  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

const DIAS_SEMANA = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

/**
 * Formata agenda de um dia para envio via WhatsApp
 */
function formatarAgendaParaWhatsApp(itens, dataStr) {
  const dataObj = dataStr ? new Date(dataStr + 'T12:00:00') : new Date();
  const diaSemana = DIAS_SEMANA[dataObj.getDay()];
  const dataBr = formatarDataBr(dataStr || '');
  let msg = `📅 *Agenda - ${diaSemana}, ${dataBr}*\n\n`;
  if (itens.length === 0) {
    msg += 'Nenhuma atividade agendada.';
    return msg;
  }
  itens.forEach((item, i) => {
    const tipo = labelTipo(item.tipo);
    const titulo = item.titulo || 'Sem título';
    const hora = (item.hora || '').substring(0, 5);
    const local = item.local ? ` • ${item.local}` : '';
    const paciente = item.pacienteNome ? ` • Paciente: ${item.pacienteNome}` : '';
    msg += `${i + 1}. *${hora}* - ${tipo}: ${titulo}${local}${paciente}\n`;
  });
  return msg.trim();
}

/**
 * Formata agenda de múltiplos dias para WhatsApp.
 * Usado pelo botão: 0-18h = hoje+amanhã; após 18h = próximos 2 dias.
 */
function formatarAgendaMultiplosDiasParaWhatsApp(diasComItens) {
  const partes = diasComItens.map(({ dataStr, itens }) => formatarAgendaParaWhatsApp(itens, dataStr));
  return partes.join('\n\n');
}

/**
 * Adiciona um novo local à lista se ainda não existir
 */
async function adicionarLocalSeNovo(local) {
  const nome = (local || '').trim();
  if (!nome) return;
  const lista = await listarLocais();
  const nomeNorm = nome.toLowerCase().trim();
  if (lista.some(l => (l || '').toLowerCase().trim() === nomeNorm)) return;
  lista.push(nome);
  await firebase.firestore().collection('config').doc('locais').set({ lista }, { merge: true });
}
