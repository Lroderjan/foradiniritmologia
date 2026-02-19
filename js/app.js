// Configuração do Firebase
const firebaseConfig = {
  apiKey: "AIzaSyCKMFW4FPMMn2e6rn-B_n6QH_P_H87hyos",
  authDomain: "foradiniritmologia.firebaseapp.com",
  projectId: "foradiniritmologia",
  storageBucket: "foradiniritmologia.firebasestorage.app",
  messagingSenderId: "156549263112",
  appId: "1:156549263112:web:3893448846405a2ae686bd",
  measurementId: "G-9F3TNB21J1"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

async function carregarLembretesCrm() {
  const listaEl = document.getElementById('crmLista');
  if (!listaEl) return;
  listaEl.innerHTML = '<p class="modulo-lista-empty">Carregando...</p>';
  const uid = auth.currentUser?.uid;
  if (!uid) {
    listaEl.innerHTML = '<p class="modulo-lista-empty">Faça login para ver os lembretes.</p>';
    return;
  }
  try {
    const snapshot = await db.collection('lembretes_revisao')
      .where('userId', '==', uid)
      .where('status', '==', 'pendente')
      .orderBy('dataPrevista')
      .get();
    const lembretes = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    if (lembretes.length === 0) {
      listaEl.innerHTML = '<p class="modulo-lista-empty">Nenhum lembrete de revisão pendente.</p>';
      return;
    }
    const pacienteIds = [...new Set(lembretes.map(l => l.pacienteId).filter(Boolean))];
    const pacientesMap = {};
    for (const pid of pacienteIds) {
      try {
        const doc = await db.collection('pacientes').doc(pid).get();
        if (doc.exists) pacientesMap[pid] = doc.data()?.nome || 'Paciente';
      } catch (_) { pacientesMap[pid] = 'Paciente'; }
    }
    listaEl.innerHTML = lembretes.map(l => {
      const nome = pacientesMap[l.pacienteId] || 'Paciente';
      const dataBr = l.dataPrevista && typeof formatarDataBr === 'function' ? formatarDataBr(l.dataPrevista) : (l.dataPrevista || '—');
      const prazo = l.prazoDias ? (l.prazoDias + ' dias') : '';
      const url = window.location.origin + (window.location.pathname.replace(/[^/]*$/, '') || '/') + 'prontuario.html?id=' + encodeURIComponent(l.pacienteId || '') + '&tipo=atendimento';
      return `<div class="crm-lembrete-item" data-paciente-id="${escaparAttr(l.pacienteId)}">
        <div class="crm-lembrete-nome">${escaparHtml(nome)}</div>
        <div class="crm-lembrete-detalhes">Retorno previsto: ${dataBr}${prazo ? ' (prazo: ' + prazo + ')' : ''}</div>
        <a href="${escaparAttr(url)}" target="_blank" class="btn-secondary btn-sm">Abrir prontuário</a>
      </div>`;
    }).join('');
  } catch (e) {
    console.warn('Erro ao carregar lembretes CRM:', e);
    listaEl.innerHTML = '<p class="modulo-lista-empty">Erro ao carregar. Verifique a conexão e tente novamente.</p>';
  }
}

async function fazerLogin(email, password) {
  const emailTrimmed = (email || '').trim();
  if (!emailTrimmed || !password) throw new Error('Por favor, preencha todos os campos.');
  return auth.signInWithEmailAndPassword(emailTrimmed, password);
}

async function cadastrarUsuario(dados) {
  const { email, senha, senhaConfirm, nomeCompleto, dataNascimento, telefone, crm } = dados;
  const emailTrimmed = (email || '').trim().toLowerCase();
  if (!emailTrimmed || !senha || !nomeCompleto) throw new Error('Preencha nome, e-mail e senha.');
  if (!crm || !crm.trim()) throw new Error('Informe o CRM.');
  if (senha !== senhaConfirm) throw new Error('As senhas não coincidem.');

  const crmValidado = await validarCrmAtivo(crm);
  if (!crmValidado.ativo) {
    throw new Error(crmValidado.mensagem || 'CRM inválido ou inativo. Verifique no portal do CFM.');
  }
  const crmFormatado = (crm || '').trim().toUpperCase();
  const erroSenha = validarSenha(senha);
  if (erroSenha) throw new Error(erroSenha);

  const vazamento = await senhaEmVazamento(senha);
  if (vazamento.comprometida) {
    const err = new Error('Cadastro não concluído. Esta senha foi exposta em vazamentos de dados (dark web). Escolha outra senha por segurança.');
    err.code = 'senha-vazada';
    throw err;
  }

  const dataFormatada = parseDataBr((dataNascimento || '').trim());
  if (dataNascimento && dataNascimento.trim() && !dataFormatada) {
    throw new Error('Data de nascimento inválida. Use o formato dd/mm/aaaa.');
  }

  try {
    const fn = firebase.app().functions('us-central1').httpsCallable('cadastrarUsuario');
    const res = await fn({
      email: emailTrimmed,
      senha,
      nomeCompleto: (nomeCompleto || '').trim(),
      dataNascimento: (dataNascimento || '').trim(),
      telefone: (telefone || '').trim(),
      crm: crmFormatado
    });
    if (res?.data?.sucesso) {
      return { user: { uid: 'ok' } };
    }
    throw new Error(res?.data?.mensagem || 'Erro ao cadastrar.');
  } catch (e) {
    if (e?.code === 'functions/not-found' || (e?.message || '').toLowerCase().includes('not found')) {
      return cadastrarUsuarioCliente(dados);
    }
    throw e;
  }
}

async function cadastrarUsuarioCliente(dados) {
  const { email, senha, senhaConfirm, nomeCompleto, dataNascimento, telefone, crm } = dados;
  const emailTrimmed = (email || '').trim().toLowerCase();
  const crmFormatado = (crm || '').trim().toUpperCase();
  const dataFormatada = parseDataBr((dataNascimento || '').trim());

  const credencial = await auth.createUserWithEmailAndPassword(emailTrimmed, senha);
  const uid = credencial.user.uid;
  const senhaHash = await hashSha1(senha);

  const batch = db.batch();
  batch.set(db.collection('usuarios').doc(uid), {
    nomeCompleto: (nomeCompleto || '').trim(),
    crm: crmFormatado,
    dataNascimento: dataFormatada || null,
    telefone: (telefone || '').trim() || null,
    email: emailTrimmed,
    lastPasswordChange: firebase.firestore.FieldValue.serverTimestamp(),
    lastPasswordHash: senhaHash,
    criadoEm: firebase.firestore.FieldValue.serverTimestamp(),
    atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
  });
  if (dataFormatada) {
    const emailKey = emailTrimmed.replace(/\./g, '_').replace(/@/g, '_at_');
    batch.set(db.collection('usuarios_email').doc(emailKey), {
      dataNascimento: dataFormatada,
      uid,
      atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
    });
  }
  await batch.commit();

  return credencial;
}

// ========== Views (templates dinâmicos) ==========

const LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" /></svg>';
const ICON_HOME = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/></svg>';
const ICON_USER = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/></svg>';
const ICON_PLUS = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>';
const ICON_EDIT = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>';
const ICON_TRASH = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>';
const ICON_SEARCH = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z"/></svg>';
const ICON_STETHOSCOPE = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4.26 10.147a60.438 60.438 0 00-.491 6.347A48.62 48.62 0 0112 20.904a48.62 48.62 0 018.232-4.41 60.46 60.46 0 00-.491-6.347m-15.482 0a50.636 50.636 0 00-2.922-1.263 48.855 48.855 0 00-8.096 4.093A48.62 48.62 0 0112 20.904a48.62 48.62 0 018.232-4.41 50.636 50.636 0 00-2.922-1.263M12 3.25a48.635 48.635 0 017.227 2.328 48.62 48.62 0 016.5 6.5 48.62 48.62 0 012.328 7.227M9 12l3 3m0 0l3-3m-3 3V3"/></svg>';
const ICON_SURGERY = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4v16M18 4v16M6 8h12M6 16h12M8 2v4M16 2v4M12 10v4M10 14h4"/></svg>';

function viewHeader(titulo, subtitulo, showLogout) {
  return `
    <header class="app-header">
      <div class="header-inner">
        <div class="header-brand">
          <div class="header-logo">${LOGO_SVG}</div>
          <div>
            <h1 class="header-title">${titulo}</h1>
            <p class="header-subtitle">${subtitulo}</p>
          </div>
        </div>
        ${showLogout ? '<button type="button" data-action="logout" class="btn-logout">Sair</button>' : ''}
      </div>
    </header>
  `;
}

function viewLogin(mensagem, tipoMensagem) {
  const msgClass = tipoMensagem === 'success' ? 'message-box message-success' : 'message-box message-error';
  const msgHtml = mensagem
    ? `<div id="messageBox" class="${msgClass}">${escaparHtml(mensagem)}</div>`
    : '<div id="messageBox" class="message-box hidden"></div>';

  return `
    <main class="main-login">
      <div class="login-container">
        <div class="card">
          <div class="card-body">
            <h2 class="login-title">Acessar conta</h2>
            <p class="login-subtitle">Entre com suas credenciais</p>
            <form id="loginForm">
              <div class="form-group">
                <label for="email" class="form-label">E-mail</label>
                <input type="email" id="email" name="email" required autocomplete="email" placeholder="seu@email.com" class="form-input" />
              </div>
              <div class="form-group">
                <label for="password" class="form-label">Senha</label>
                <input type="password" id="password" name="password" required autocomplete="current-password" placeholder="••••••••" class="form-input" />
              </div>
              <div class="form-row">
                <label class="form-checkbox">
                  <input type="checkbox" id="remember" name="remember" />
                  <span>Lembrar-me</span>
                </label>
                <a href="#" data-action="ir-esqueci-senha" class="form-link">Esqueceu a senha?</a>
              </div>
              <div class="form-group">
                <button type="submit" id="submitBtn" class="btn-primary">Entrar</button>
              </div>
            </form>
            <div class="divider">
              <div class="divider-line"></div>
              <div class="divider-text"><span>ou</span></div>
            </div>
            <p class="login-subtitle footer-register">Não tem conta? <a href="#" data-action="ir-cadastro" class="form-link">Criar conta</a></p>
          </div>
          <div class="card-footer">
            <p class="footer-note">Acesso restrito a profissionais de saúde autorizados.</p>
          </div>
        </div>
        ${msgHtml}
      </div>
    </main>
    <footer class="app-footer"><p>&copy; Foradini Ritmologia. Todos os direitos reservados.</p></footer>
  `;
}

function viewEsqueciSenha(mensagem, tipoMensagem) {
  const msgClass = tipoMensagem === 'success' ? 'message-box message-success' : 'message-box message-error';
  const msgHtml = mensagem
    ? `<div id="messageBox" class="${msgClass}">${escaparHtml(mensagem)}</div>`
    : '<div id="messageBox" class="message-box hidden"></div>';

  return `
    <main class="main-login">
      <div class="login-container">
        <a href="#" data-action="ir-login" class="form-link form-link-back">← Voltar ao login</a>
        <div class="card">
          <div class="card-body">
            <h2 class="login-title">Esqueceu a senha?</h2>
            <p class="login-subtitle">Informe seu e-mail. Enviaremos um link para redefinir sua senha. Na próxima etapa, será necessário confirmar sua data de nascimento.</p>
            <form id="esqueciForm">
              <div class="form-group">
                <label for="resetEmail" class="form-label">E-mail</label>
                <input type="email" id="resetEmail" name="email" required autocomplete="email" placeholder="seu@email.com" class="form-input" />
              </div>
              <div class="form-group">
                <button type="submit" id="esqueciBtn" class="btn-primary">Enviar link de redefinição</button>
              </div>
            </form>
          </div>
          <div class="card-footer">
            <p class="footer-note">O link expira em 1 hora. Verifique sua caixa de spam.</p>
          </div>
        </div>
        ${msgHtml}
      </div>
    </main>
    <footer class="app-footer"><p>&copy; Foradini Ritmologia. Todos os direitos reservados.</p></footer>
  `;
}

function viewRegister(mensagem, tipoMensagem, senhaVazada, formData) {
  const msgClass = senhaVazada ? 'message-box message-senha-vazada' : (tipoMensagem === 'success' ? 'message-box message-success' : 'message-box message-error');
  const msgHtml = mensagem
    ? `<div id="messageBox" class="${msgClass}">${escaparHtml(mensagem)}</div>`
    : '<div id="messageBox" class="message-box hidden"></div>';
  const inputSenhaClass = senhaVazada ? 'form-input senha-vazada' : 'form-input';
  const d = formData || {};
  const v = (x) => escaparAttr(d[x] || '');

  return `
    <main class="main-login">
      <div class="login-container register-container">
        <a href="#" data-action="ir-login" class="form-link form-link-back">← Voltar ao login</a>
        <div class="card">
          <div class="card-body">
            <h2 class="login-title">Criar conta</h2>
            <p class="login-subtitle">Preencha seus dados para se cadastrar</p>
            <form id="registerForm">
              <div class="form-group">
                <label for="regNome" class="form-label">Nome completo</label>
                <input type="text" id="regNome" name="nomeCompleto" required autocomplete="name" placeholder="Maria da Silva" class="form-input" value="${v('nomeCompleto')}" />
              </div>
              <div class="form-group">
                <label for="regDataNasc" class="form-label">Data de nascimento</label>
                <input type="text" id="regDataNasc" name="dataNascimento" placeholder="dd/mm/aaaa" class="form-input" maxlength="10" inputmode="numeric" autocomplete="bday" value="${v('dataNascimento')}" />
              </div>
              <div class="form-group">
                <label for="regCrm" class="form-label">CRM (Conselho Regional de Medicina)</label>
                <input type="text" id="regCrm" name="crm" required placeholder="123456/SP" class="form-input" maxlength="12" value="${v('crm')}" />
                <p class="form-hint">Formato: número/UF (ex: 123456/SP). Será validado no cadastro.</p>
              </div>
              <div class="form-group">
                <label for="regTelefone" class="form-label">Telefone (com DDD)</label>
                <input type="tel" id="regTelefone" name="telefone" placeholder="(11) 99999-9999" class="form-input" maxlength="15" value="${v('telefone')}" />
              </div>
              <div class="form-group">
                <label for="regEmail" class="form-label">E-mail</label>
                <input type="email" id="regEmail" name="email" required autocomplete="email" placeholder="seu@email.com" class="form-input" value="${v('email')}" />
              </div>
              <div class="form-group">
                <label for="regSenha" class="form-label">Senha</label>
                <input type="password" id="regSenha" name="senha" required autocomplete="new-password" placeholder="••••••••" class="${inputSenhaClass}" minlength="8" aria-label="Senha" />
                <p class="form-hint">Mínimo 8 caracteres, com maiúscula, minúscula, número e caractere especial (!@#$%^&* etc.).</p>
              </div>
              <div class="form-group">
                <label for="regSenhaConf" class="form-label">Confirmar senha</label>
                <input type="password" id="regSenhaConf" name="senhaConfirm" required autocomplete="new-password" placeholder="••••••••" class="${inputSenhaClass}" minlength="8" aria-label="Confirmar senha" />
              </div>
              <div class="form-group">
                <button type="submit" id="registerBtn" class="btn-primary">Cadastrar</button>
              </div>
            </form>
          </div>
          <div class="card-footer">
            <p class="footer-note">Ao cadastrar, você concorda com os termos de uso do portal.</p>
          </div>
        </div>
        ${msgHtml}
      </div>
    </main>
    <footer class="app-footer"><p>&copy; Foradini Ritmologia. Todos os direitos reservados.</p></footer>
  `;
}

function viewDashboard(user) {
  const nomeInicial = user?.displayName || user?.email?.split('@')[0] || 'Médico(a)';
  const tiposOptions = (typeof TIPOS_AGENDA !== 'undefined' ? TIPOS_AGENDA : [
    { id: 'consultorio', label: 'Consultório' },
    { id: 'hospitalar', label: 'Visita hospitalar' },
    { id: 'cirurgia', label: 'Cirurgia' },
    { id: 'congresso', label: 'Congresso' },
    { id: 'palestra', label: 'Palestra' },
    { id: 'evento', label: 'Evento' },
    { id: 'curso', label: 'Curso' },
    { id: 'aula', label: 'Aula' },
    { id: 'pessoal', label: 'Pessoal' }
  ]).map(t => `<option value="${escaparAttr(t.id)}">${escaparHtml(t.label)}</option>`).join('');
  return `
    <div class="app-layout">
      <aside class="sidebar">
        <nav class="sidebar-nav">
          <button type="button" data-action="menu-item" data-panel="dashboard" class="sidebar-item active" aria-current="page">
            <span class="sidebar-icon" aria-hidden="true">${ICON_HOME}</span>
            <span>Início</span>
          </button>
          <button type="button" data-action="menu-item" data-panel="paciente" class="sidebar-item">
            <span class="sidebar-icon" aria-hidden="true">${ICON_USER}</span>
            <span>Paciente</span>
          </button>
          <button type="button" data-action="menu-item" data-panel="atendimento" class="sidebar-item">
            <span class="sidebar-icon" aria-hidden="true">${ICON_STETHOSCOPE}</span>
            <span>Atendimento</span>
          </button>
          <button type="button" data-action="menu-item" data-panel="solicitarCirurgia" class="sidebar-item">
            <span class="sidebar-icon" aria-hidden="true">${ICON_SURGERY}</span>
            <span>Solicitar cirurgia</span>
          </button>
          <button type="button" data-action="menu-item" data-panel="cirurgia" class="sidebar-item">
            <span class="sidebar-icon" aria-hidden="true">${ICON_SURGERY}</span>
            <span>Cirurgia</span>
          </button>
          <button type="button" data-action="menu-item" data-panel="crm" class="sidebar-item">
            <span class="sidebar-icon" aria-hidden="true">${ICON_USER}</span>
            <span>CRM</span>
          </button>
        </nav>
      </aside>
      <div class="main-wrapper">
        <div id="dashboardContent" class="layout-panel active">
        <div class="dashboard-card">
          <h2 class="dashboard-title">Bem-vindo Dr(a) <span id="userWelcomeName">${escaparHtml(nomeInicial)}</span></h2>
        </div>
        <div class="dashboard-card agenda-card">
          <div class="agenda-header">
            <h3 class="dashboard-subtitle">Agenda</h3>
            <div class="agenda-header-actions">
              <button type="button" data-action="enviar-agenda-whatsapp" class="btn-secondary btn-agenda-whatsapp" title="Enviar agenda para WhatsApp">
                <svg class="btn-whatsapp-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                WhatsApp
              </button>
              <button type="button" data-action="nova-atividade" class="btn-secondary btn-agenda-add"><span class="btn-icon">${ICON_PLUS}</span>Nova atividade</button>
            </div>
          </div>
          <p class="dashboard-text">Consultório, visitas hospitalares e cirurgias.</p>
          <label class="form-checkbox agenda-lembrete-option">
            <input type="checkbox" id="lembreteAgendaEmail" data-action="toggle-lembrete-email" />
            <span>Receber lembrete diário por e-mail às 22h (agenda do dia seguinte)</span>
          </label>
          <div id="agendaList" class="agenda-list">
            <p class="agenda-loading">Carregando...</p>
          </div>
          <div id="agendaVazio" class="agenda-vazio hidden">
            <p>Nenhuma atividade agendada. Clique em "Nova atividade" para começar.</p>
          </div>
        </div>
      </div>
        <div id="pacientePanel" class="layout-panel" aria-hidden="true">
          <div class="paciente-panel-inner">
            <h2 class="paciente-panel-title">Pacientes</h2>
            <div class="paciente-actions">
              <button type="button" data-action="cadastrar-paciente" class="btn-primary btn-cadastrar-paciente"><span class="btn-icon">${ICON_PLUS}</span>Cadastrar Novo Paciente</button>
            </div>
            <div class="paciente-busca-section">
              <label for="pacienteBuscaInput" class="form-label">Buscar Paciente</label>
              <div class="paciente-busca-input-wrap">
                <span class="paciente-busca-icon" aria-hidden="true">${ICON_SEARCH}</span>
                <input type="text" id="pacienteBuscaInput" class="form-input paciente-busca-input" placeholder="Digite o nome para buscar..." autocomplete="off" />
              </div>
              <div id="pacienteBuscaResultados" class="paciente-busca-resultados hidden" aria-live="polite"></div>
            </div>
          </div>
        </div>
        <div id="atendimentoPanel" class="layout-panel" aria-hidden="true">
          <div class="modulo-panel-inner atendimento-panel-inner">
            <h2 class="modulo-panel-title">Atendimento</h2>
            <p class="modulo-panel-desc">Busque o paciente para visualizar seus atendimentos (Consulta Ambulatorial, Visita Hospitalar, Resposta de Parecer) organizados do mais recente para o mais antigo.</p>
            <div class="modulo-busca-section">
              <label for="atendimentoBuscaInput" class="form-label">Buscar Paciente</label>
              <div class="paciente-busca-input-wrap">
                <span class="paciente-busca-icon" aria-hidden="true">${ICON_SEARCH}</span>
                <input type="text" id="atendimentoBuscaInput" class="form-input paciente-busca-input" placeholder="Digite o nome para buscar..." autocomplete="off" />
              </div>
              <div id="atendimentoBuscaResultados" class="paciente-busca-resultados hidden" aria-live="polite"></div>
            </div>
            <div id="atendimentoListaWrap" class="modulo-lista-wrap hidden">
              <h3 class="modulo-lista-titulo">Atendimentos do paciente</h3>
              <div id="atendimentoLista" class="modulo-lista"></div>
            </div>
          </div>
        </div>
        <div id="solicitarCirurgiaPanel" class="layout-panel" aria-hidden="true">
          <div class="modulo-panel-inner solicitar-cirurgia-panel-inner">
            <h2 class="modulo-panel-title">Solicitar cirurgia</h2>
            <p class="modulo-panel-desc">Solicitação de procedimento cirúrgico vinculada ao atendimento em curso.</p>
            <div id="solicitarCirurgiaHeaderWrap" class="solicitar-cirurgia-header-wrap hidden">
              <div class="solicitar-cirurgia-header" id="solicitarCirurgiaHeader"></div>
            </div>
            <p id="solicitarCirurgiaSemPaciente" class="modulo-lista-empty">Selecione um paciente no atendimento e clique em &quot;Solicitar cirurgia&quot; ou busque o paciente abaixo.</p>
            <div class="modulo-busca-section">
              <label for="solicitarCirurgiaBuscaInput" class="form-label">Buscar Paciente</label>
              <div class="paciente-busca-input-wrap">
                <span class="paciente-busca-icon" aria-hidden="true">${ICON_SEARCH}</span>
                <input type="text" id="solicitarCirurgiaBuscaInput" class="form-input paciente-busca-input" placeholder="Digite o nome para buscar..." autocomplete="off" />
              </div>
              <div id="solicitarCirurgiaBuscaResultados" class="paciente-busca-resultados hidden" aria-live="polite"></div>
            </div>
          </div>
        </div>
        <div id="crmPanel" class="layout-panel" aria-hidden="true">
          <div class="modulo-panel-inner crm-panel-inner">
            <h2 class="modulo-panel-title">CRM - Lembretes de revisão</h2>
            <p class="modulo-panel-desc">Lembretes para o paciente marcar consulta de revisão no período indicado no atendimento.</p>
            <div id="crmListaWrap" class="modulo-lista-wrap">
              <div id="crmLista" class="modulo-lista">
                <p class="modulo-lista-empty">Carregando...</p>
              </div>
            </div>
          </div>
        </div>
        <div id="cirurgiaPanel" class="layout-panel" aria-hidden="true">
          <div class="modulo-panel-inner cirurgia-panel-inner">
            <h2 class="modulo-panel-title">Cirurgia</h2>
            <p class="modulo-panel-desc">Busque o paciente para visualizar seus procedimentos cirúrgicos.</p>
            <div class="modulo-busca-section">
              <label for="cirurgiaBuscaInput" class="form-label">Buscar Paciente</label>
              <div class="paciente-busca-input-wrap">
                <span class="paciente-busca-icon" aria-hidden="true">${ICON_SEARCH}</span>
                <input type="text" id="cirurgiaBuscaInput" class="form-input paciente-busca-input" placeholder="Digite o nome para buscar..." autocomplete="off" />
              </div>
              <div id="cirurgiaBuscaResultados" class="paciente-busca-resultados hidden" aria-live="polite"></div>
            </div>
            <div id="cirurgiaListaWrap" class="modulo-lista-wrap hidden">
              <h3 class="modulo-lista-titulo">Procedimentos cirúrgicos do paciente</h3>
              <div id="cirurgiaLista" class="modulo-lista"></div>
            </div>
          </div>
        </div>
      </div>
      <div id="agendaModal" class="modal-overlay hidden">
        <div class="modal-card modal-agenda">
          <div class="modal-agenda-header">
            <h2 class="login-title">Agenda</h2>
            <button type="button" data-action="fechar-agenda-modal" class="btn-modal-close" aria-label="Fechar">&times;</button>
          </div>
          <form id="agendaForm">
            <input type="hidden" id="agendaId" name="id" />
            <div class="form-group">
              <label for="agendaTipo" class="form-label">Tipo</label>
              <select id="agendaTipo" name="tipo" class="form-input" required>
                ${tiposOptions}
              </select>
            </div>
            <div class="form-group">
              <label for="agendaTitulo" class="form-label">Título / Descrição</label>
              <input type="text" id="agendaTitulo" name="titulo" class="form-input" placeholder="Ex: Consulta controle, Congresso da SOBRAC (opcional)" maxlength="120" />
            </div>
            <div class="form-group">
              <label for="agendaData" class="form-label">Data</label>
              <input type="text" id="agendaData" name="data" class="form-input" required placeholder="Clique para selecionar" readonly />
            </div>
            <div class="form-group">
              <label class="form-label">Horário (24h)</label>
              <div class="time-picker-agenda">
                  <select id="agendaHoraH" class="form-input time-picker-select" aria-label="Hora">
                  ${Array.from({ length: 24 }, (_, i) => `<option value="${String(i).padStart(2, '0')}" ${i === 8 ? 'selected' : ''}>${String(i).padStart(2, '0')}</option>`).join('')}
                  </select>
                  <span class="time-picker-sep">:</span>
                  <select id="agendaHoraM" class="form-input time-picker-select" aria-label="Minutos">
                  ${[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map(m => `<option value="${String(m).padStart(2, '0')}" ${m === 0 ? 'selected' : ''}>${String(m).padStart(2, '0')}</option>`).join('')}
                  </select>
                  <input type="hidden" id="agendaHora" name="hora" value="08:00" />
                </div>
            </div>
            <div class="form-group">
              <label for="agendaLocalSelect" class="form-label">Local (hospital, consultório, centro cirúrgico)</label>
              <select id="agendaLocalSelect" class="form-input">
                <option value="">— Selecione ou informe outro —</option>
              </select>
              <div id="agendaLocalOutroWrap" class="agenda-local-outro hidden">
                <input type="text" id="agendaLocalOutro" class="form-input" placeholder="Informe o local" maxlength="100" />
              </div>
            </div>
            <div class="form-group">
              <label for="agendaPaciente" class="form-label">Paciente (opcional)</label>
              <input type="text" id="agendaPaciente" name="pacienteNome" class="form-input" placeholder="Nome do paciente" maxlength="120" />
            </div>
            <div class="form-group">
              <label for="agendaObs" class="form-label">Observações</label>
              <textarea id="agendaObs" name="observacoes" class="form-input form-textarea" rows="2" placeholder="Anotações adicionais" maxlength="500"></textarea>
            </div>
            <div class="form-group" id="agendaRecorrenciaGroup">
              <label class="form-checkbox agenda-recorrencia-option">
                <input type="checkbox" id="agendaRecorrente" name="recorrente" />
                <span>Evento recorrente (ex.: toda terça-feira)</span>
              </label>
              <div id="agendaRecorrenciaWrap" class="agenda-recorrencia-wrap hidden">
                <div class="form-group">
                  <label for="agendaRecorrenciaFreq" class="form-label">Repetir</label>
                  <select id="agendaRecorrenciaFreq" class="form-input">
                    <option value="semanal">Semanalmente</option>
                    <option value="quinzenal">A cada 2 semanas</option>
                    <option value="mensal">Mensalmente</option>
                  </select>
                </div>
                <div class="form-group">
                  <label for="agendaDataFim" class="form-label">Até quando</label>
                  <input type="text" id="agendaDataFim" class="form-input" placeholder="Data de término" readonly />
                </div>
              </div>
            </div>
            <div class="form-group modal-agenda-actions">
              <button type="submit" id="agendaSubmitBtn" class="btn-primary">Salvar</button>
              <button type="button" data-action="fechar-agenda-modal" class="btn-secondary">Cancelar</button>
            </div>
          </form>
          <div id="agendaModalMsg" class="message-box hidden"></div>
        </div>
      </div>
      <div id="trocaSenhaModal" class="modal-overlay hidden">
        <div class="modal-card">
          <h2 class="login-title">Atualização obrigatória de senha</h2>
          <p class="login-subtitle">Por questões de segurança, sua senha deve ser alterada a cada 6 meses. A nova senha não pode ser igual à anterior.</p>
          <form id="trocaSenhaForm">
            <div class="form-group">
              <label for="trocaSenhaAtual" class="form-label">Senha atual</label>
              <input type="password" id="trocaSenhaAtual" required autocomplete="current-password" placeholder="••••••••" class="form-input" />
            </div>
            <div class="form-group">
              <label for="trocaSenhaNova" class="form-label">Nova senha</label>
              <input type="password" id="trocaSenhaNova" required autocomplete="new-password" placeholder="••••••••" class="form-input" minlength="8" />
              <p class="form-hint">Mínimo 8 caracteres, maiúscula, minúscula, número e caractere especial.</p>
            </div>
            <div class="form-group">
              <label for="trocaSenhaConf" class="form-label">Confirmar nova senha</label>
              <input type="password" id="trocaSenhaConf" required autocomplete="new-password" placeholder="••••••••" class="form-input" minlength="8" />
            </div>
            <div class="form-group">
              <button type="submit" id="trocaSenhaBtn" class="btn-primary">Atualizar senha</button>
            </div>
          </form>
          <div id="trocaSenhaMsg" class="message-box hidden"></div>
        </div>
      </div>
      <div id="cadastrarPacienteModal" class="modal-overlay hidden">
        <div class="modal-card">
          <div class="modal-agenda-header">
            <h2 class="login-title">Cadastrar Novo Paciente</h2>
            <button type="button" data-action="fechar-cadastrar-paciente-modal" class="btn-modal-close" aria-label="Fechar">&times;</button>
          </div>
          <form id="cadastrarPacienteForm">
            <div class="form-group">
              <label for="pacienteNome" class="form-label">Nome completo *</label>
              <input type="text" id="pacienteNome" name="nome" class="form-input" required placeholder="Nome do paciente" maxlength="120" />
            </div>
            <div class="form-group">
              <label class="form-checkbox">
                <input type="checkbox" id="pacienteNomeSocial" name="nomeSocialCheck" />
                <span>Nome social</span>
              </label>
            </div>
            <div id="pacienteNomeSocialWrap" class="paciente-nome-social-wrap hidden">
              <div class="form-group">
                <label for="pacienteNomeSocialInput" class="form-label">Nome social</label>
                <input type="text" id="pacienteNomeSocialInput" name="nomeSocial" class="form-input" placeholder="Nome pelo qual o paciente prefere ser chamado(a)" maxlength="120" />
              </div>
              <div class="form-group">
                <label for="pacienteGenero" class="form-label">Gênero</label>
                <select id="pacienteGenero" name="genero" class="form-input">
                  <option value="">— Selecione —</option>
                  <option value="cis_m">Cisgênero masculino</option>
                  <option value="cis_f">Cisgênero feminino</option>
                  <option value="trans_m">Transgênero masculino</option>
                  <option value="trans_f">Transgênero feminino</option>
                  <option value="nao_bin">Não-binário</option>
                  <option value="outro">Outro</option>
                  <option value="nao_inf">Prefiro não informar</option>
                </select>
              </div>
            </div>
            <div class="form-group">
              <label for="pacienteDataNasc" class="form-label">Data de nascimento *</label>
              <input type="text" id="pacienteDataNasc" name="dataNascimento" class="form-input" required placeholder="dd/mm/aaaa" readonly />
            </div>
            <div class="form-group">
              <label for="pacienteIdade" class="form-label">Idade (calculada)</label>
              <input type="text" id="pacienteIdade" class="form-input form-input-readonly" readonly placeholder="Preencha a data de nascimento" tabindex="-1" />
            </div>
            <div class="form-group">
              <label for="pacienteSexo" class="form-label">Sexo</label>
              <select id="pacienteSexo" name="sexo" class="form-input">
                <option value="">— Selecione —</option>
                <option value="M">Masculino</option>
                <option value="F">Feminino</option>
              </select>
            </div>
            <div class="form-group">
              <label for="pacienteTelefone" class="form-label">Telefone (opcional)</label>
              <input type="tel" id="pacienteTelefone" name="telefone" class="form-input" placeholder="(11) 99999-9999" maxlength="15" />
            </div>
            <div class="form-group">
              <label for="pacienteEmail" class="form-label">E-mail (opcional)</label>
              <input type="email" id="pacienteEmail" name="email" class="form-input" placeholder="email@exemplo.com" />
            </div>
            <div class="form-group modal-agenda-actions">
              <button type="submit" id="cadastrarPacienteBtn" class="btn-primary">Cadastrar</button>
              <button type="button" data-action="fechar-cadastrar-paciente-modal" class="btn-secondary">Cancelar</button>
            </div>
          </form>
          <div id="cadastrarPacienteMsg" class="message-box hidden"></div>
        </div>
      </div>
      <div id="pacienteCadastradoModal" class="modal-overlay hidden">
        <div class="modal-card">
          <div class="modal-agenda-header">
            <h2 class="login-title">Cadastro concluído</h2>
            <button type="button" data-action="fechar-paciente-cadastrado-modal" class="btn-modal-close" aria-label="Fechar">&times;</button>
          </div>
          <div class="paciente-cadastrado-body">
            <p class="paciente-cadastrado-msg">Paciente cadastrado com sucesso!</p>
            <p class="paciente-cadastrado-nome"><strong id="pacienteCadastradoNome"></strong></p>
            <p class="paciente-cadastrado-prontuario">Prontuário: <strong id="pacienteCadastradoProntNum"></strong></p>
            <div class="paciente-cadastrado-buttons">
              <button type="button" data-action="paciente-iniciar-atendimento" class="btn-primary btn-cadastrado-action">Iniciar atendimento</button>
              <button type="button" data-action="paciente-procedimento-cirurgico" class="btn-primary btn-cadastrado-action">Procedimento cirúrgico</button>
            </div>
          </div>
        </div>
      </div>
      <div id="pacienteResumoModal" class="modal-overlay hidden">
        <div class="modal-card modal-compact modal-resumo">
          <div class="modal-agenda-header">
            <h2 class="login-title" id="pacienteResumoTitulo">Resumo</h2>
            <button type="button" data-action="fechar-paciente-resumo-modal" class="btn-modal-close" aria-label="Fechar">&times;</button>
          </div>
          <div class="paciente-resumo-body">
            <p id="pacienteResumoConteudo" class="paciente-resumo-texto"></p>
            <p id="pacienteResumoVazio" class="paciente-resumo-vazio hidden">Nenhum atendimento registrado para este paciente.</p>
          </div>
        </div>
      </div>
      <div id="pacienteOpcoesModal" class="modal-overlay hidden">
        <div class="modal-card modal-compact">
          <div class="modal-agenda-header">
            <h2 class="login-title" id="pacienteOpcoesTitulo">Opções do paciente</h2>
            <button type="button" data-action="fechar-paciente-opcoes-modal" class="btn-modal-close" aria-label="Fechar">&times;</button>
          </div>
          <div class="paciente-opcoes-body">
            <button type="button" data-action="paciente-atualizar-cadastro" class="btn-opcao-paciente">Atualizar cadastro</button>
            <button type="button" data-action="paciente-atendimento" class="btn-opcao-paciente">Atendimento</button>
            <button type="button" data-action="paciente-cirurgia" class="btn-opcao-paciente">Cirurgia</button>
            <button type="button" data-action="paciente-ver-resumo-caso" class="btn-opcao-paciente">Ver resumo do caso</button>
            <button type="button" data-action="paciente-ver-resumo-ultimo" class="btn-opcao-paciente">Ver resumo do último atendimento</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

// ========== Renderização dinâmica ==========

const MESES_EXPIRACAO_SENHA = 6;

async function carregarAgenda(uid) {
  const listEl = document.getElementById('agendaList');
  const vazioEl = document.getElementById('agendaVazio');
  if (!listEl) return;
  try {
    const itens = await listarAgenda(uid);
    if (itens.length === 0) {
      listEl.classList.add('hidden');
      if (vazioEl) vazioEl.classList.remove('hidden');
    } else {
      if (vazioEl) vazioEl.classList.add('hidden');
      listEl.classList.remove('hidden');
      const grupos = agruparAgendaPorData(itens);
      listEl.innerHTML = grupos.map(({ data, itens: itensDoDia }) => {
        const dataBr = formatarDataBr(data);
        const dataObj = data ? new Date(data + 'T12:00:00') : new Date();
        const diaSemana = typeof DIAS_SEMANA !== 'undefined' ? DIAS_SEMANA[dataObj.getDay()] : '';
        const headerHtml = `<div class="agenda-day-header">${escaparHtml(diaSemana)} — ${dataBr}</div>`;
        const itemsHtml = itensDoDia.map(item => {
          const tipoClass = `agenda-tipo-${item.tipo || 'consultorio'}`;
          const titulo = escaparHtml(item.titulo || 'Sem título');
          const hora = (item.hora || '08:00').substring(0, 5);
          const local = item.local ? escaparHtml(item.local) : '';
          const paciente = item.pacienteNome ? escaparHtml(item.pacienteNome) : '';
          const localHtml = local ? `<span class="agenda-local">${local}</span>` : '';
          const pacienteHtml = paciente ? `<span class="agenda-paciente">${paciente}</span>` : '';
          return `<div class="agenda-item ${tipoClass}" data-id="${escaparAttr(item.id)}">
            <div class="agenda-item-main">
              <span class="agenda-item-badge">${escaparHtml(labelTipo(item.tipo))}</span>
              <span class="agenda-item-titulo">${titulo}</span>
              ${localHtml}
              ${pacienteHtml}
            </div>
            <div class="agenda-item-meta">
              <span class="agenda-item-hora">${hora}</span>
            </div>
            <div class="agenda-item-actions">
              <button type="button" data-action="editar-atividade" data-id="${escaparAttr(item.id)}" class="btn-agenda-action" title="Editar" aria-label="Editar"><span class="btn-icon-sm">${ICON_EDIT}</span></button>
              <button type="button" data-action="excluir-atividade" data-id="${escaparAttr(item.id)}" class="btn-agenda-action btn-agenda-excluir" title="Excluir" aria-label="Excluir"><span class="btn-icon-sm">${ICON_TRASH}</span></button>
            </div>
          </div>`;
        }).join('');
        return `<div class="agenda-day-group">${headerHtml}<div class="agenda-day-items">${itemsHtml}</div></div>`;
      }).join('');
    }
  } catch (e) {
    console.warn('Erro ao carregar agenda:', e);
    listEl.innerHTML = '<p class="agenda-erro">Erro ao carregar agenda. Tente novamente.</p>';
  }
}

async function carregarBemVindo(uid) {
  const el = document.getElementById('userWelcomeName');
  if (!el) return;
  try {
    const doc = await db.collection('usuarios').doc(uid).get();
    const nome = doc.exists ? doc.data()?.nomeCompleto : null;
    if (nome) el.textContent = nome;
  } catch (e) {
    console.warn('Erro ao carregar nome:', e);
  }
}

async function carregarPreferenciasUsuario(uid) {
  const chk = document.getElementById('lembreteAgendaEmail');
  if (!chk) return;
  try {
    const doc = await db.collection('usuarios').doc(uid).get();
    chk.checked = doc.exists && doc.data()?.lembreteAgendaEmail === true;
  } catch (e) {
    console.warn('Erro ao carregar preferências:', e);
  }
}

async function abrirAgendaModal(item) {
  const modal = document.getElementById('agendaModal');
  const form = document.getElementById('agendaForm');
  if (!modal || !form) return;
  form.reset();
  document.getElementById('agendaId').value = item?.id || '';
  document.getElementById('agendaTipo').value = item?.tipo || 'consultorio';
  document.getElementById('agendaTitulo').value = item?.titulo || '';
  if (agendaDatePicker) {
    const dataStr = item?.data || new Date().toISOString().slice(0, 10);
    agendaDatePicker.setDate(dataStr, false);
    if (agendaDatePickerFim && dataStr) {
      agendaDatePickerFim.set('minDate', dataStr);
    }
  }
  const horaVal = (item?.hora || '08:00').substring(0, 5);
  const [h, m] = horaVal.split(':').map((x, i) => i === 0 ? parseInt(x, 10) || 0 : Math.floor((parseInt(x, 10) || 0) / 5) * 5);
  const horaH = document.getElementById('agendaHoraH');
  const horaM = document.getElementById('agendaHoraM');
  const horaHidden = document.getElementById('agendaHora');
  if (horaH) horaH.value = String(h).padStart(2, '0');
  if (horaM) horaM.value = String(m > 55 ? 55 : m).padStart(2, '0');
  if (horaHidden) horaHidden.value = `${String(h).padStart(2, '0')}:${String(m > 55 ? 55 : m).padStart(2, '0')}`;
  document.getElementById('agendaPaciente').value = item?.pacienteNome || '';
  document.getElementById('agendaObs').value = item?.observacoes || '';
  document.getElementById('agendaModalMsg').classList.add('hidden');
  const chkRec = document.getElementById('agendaRecorrente');
  const wrapRec = document.getElementById('agendaRecorrenciaWrap');
  if (chkRec) chkRec.checked = false;
  if (wrapRec) wrapRec.classList.add('hidden');
  if (agendaDatePickerFim) agendaDatePickerFim.clear();
  const recGroup = document.getElementById('agendaRecorrenciaGroup');
  if (recGroup) recGroup.style.display = item?.id ? 'none' : '';
  modal.classList.remove('hidden');
  if (form.scrollTop !== 0) form.scrollTop = 0;

  const selectEl = document.getElementById('agendaLocalSelect');
  const outroWrap = document.getElementById('agendaLocalOutroWrap');
  const outroInput = document.getElementById('agendaLocalOutro');
  if (selectEl && outroWrap && outroInput) {
    const locais = await listarLocais();
    selectEl.innerHTML = '<option value="">— Selecione ou informe outro —</option>' +
      locais.map(l => `<option value="${escaparAttr(l)}">${escaparHtml(l)}</option>`).join('') +
      '<option value="__outro__">+ Outro local</option>';
    selectEl.value = item?.local && locais.includes(item.local) ? item.local : '';
    outroInput.value = item?.local && !locais.includes(item.local) ? item.local : '';
    outroWrap.classList.toggle('hidden', selectEl.value !== '__outro__');
    selectEl.onchange = () => {
      const isOutro = selectEl.value === '__outro__';
      outroWrap.classList.toggle('hidden', !isOutro);
      if (!isOutro) outroInput.value = '';
    };
  }
}

function initTimePickerAgenda() {
  const horaH = document.getElementById('agendaHoraH');
  const horaM = document.getElementById('agendaHoraM');
  const horaHidden = document.getElementById('agendaHora');
  if (!horaH || !horaM || !horaHidden) return;
  const sync = () => {
    horaHidden.value = `${horaH.value}:${horaM.value}`;
  };
  horaH.addEventListener('change', sync);
  horaM.addEventListener('change', sync);
  if (horaH.dataset.inited) return;
  horaH.dataset.inited = '1';
}

let agendaDatePicker = null;

let agendaDatePickerFim = null;

function initFlatpickrAgenda() {
  const el = document.getElementById('agendaData');
  const elFim = document.getElementById('agendaDataFim');
  if (!el || typeof flatpickr === 'undefined') return;
  try {
    if (agendaDatePicker) {
      agendaDatePicker.destroy();
      agendaDatePicker = null;
    }
    if (agendaDatePickerFim) {
      agendaDatePickerFim.destroy();
      agendaDatePickerFim = null;
    }
  } catch (_) { agendaDatePicker = null; agendaDatePickerFim = null; }
  const localePt = (typeof flatpickr !== 'undefined' && flatpickr.l10ns && flatpickr.l10ns.pt) ? flatpickr.l10ns.pt : undefined;
  agendaDatePicker = flatpickr(el, {
    locale: localePt,
    dateFormat: 'Y-m-d',
    altInput: true,
    altFormat: 'l, d/m/Y',
    allowInput: false,
    onChange: function(sel) {
      if (agendaDatePickerFim && sel && sel[0]) {
        agendaDatePickerFim.set('minDate', sel[0]);
      }
    }
  });
  if (elFim) {
    agendaDatePickerFim = flatpickr(elFim, {
      locale: localePt,
      dateFormat: 'Y-m-d',
      altInput: true,
      altFormat: 'l, d/m/Y',
      allowInput: false
    });
  }
}

function fecharAgendaModal() {
  const modal = document.getElementById('agendaModal');
  if (modal) modal.classList.add('hidden');
}

async function verificarExpiracaoSenha(user) {
  try {
    const doc = await db.collection('usuarios').doc(user.uid).get();
    const data = doc.exists ? doc.data() : {};
    const lastChange = data.lastPasswordChange?.toDate?.() || data.lastPasswordChange;
    const lastHash = data.lastPasswordHash || null;

    const seisMesesMs = 180 * 24 * 60 * 60 * 1000;
    const precisaAtualizar = !lastChange || (Date.now() - lastChange.getTime()) > seisMesesMs;

    if (precisaAtualizar) {
      const modal = document.getElementById('trocaSenhaModal');
      const content = document.getElementById('dashboardContent');
      if (modal) {
        modal.classList.remove('hidden');
        modal.dataset.lastHash = lastHash || '';
      }
      if (content) content.style.opacity = '0.5';
    }
  } catch (e) {
    console.warn('Erro ao verificar expiração de senha:', e);
  }
}

let estadoMensagem = { texto: '', tipo: 'error' };
let estadoFormCadastro = null;
let currentView = 'login';

function showSuccessPopup(mensagem, aoFechar) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay popup-success';
  overlay.innerHTML = `
    <div class="modal-card popup-success-card">
      <p class="popup-success-text">${escaparHtml(mensagem)}</p>
    </div>
  `;
  document.body.appendChild(overlay);
  setTimeout(() => {
    overlay.remove();
    if (typeof aoFechar === 'function') aoFechar();
  }, 2000);
}

let ultimoPacienteCadastrado = null;
let pacienteSelecionadoParaOpcoes = null;

function mostrarModalPacienteCadastrado(prontuario, nome) {
  ultimoPacienteCadastrado = { prontuario, nome };
  const modal = document.getElementById('pacienteCadastradoModal');
  const nomeEl = document.getElementById('pacienteCadastradoNome');
  const prontEl = document.getElementById('pacienteCadastradoProntNum');
  if (modal) {
    if (nomeEl) nomeEl.textContent = nome || '';
    if (prontEl) prontEl.textContent = prontuario || '';
    modal.classList.remove('hidden');
  }
}

function fecharModalPacienteCadastrado() {
  const modal = document.getElementById('pacienteCadastradoModal');
  if (modal) modal.classList.add('hidden');
  ultimoPacienteCadastrado = null;
}

function abrirProntuarioEmNovaJanela(pacienteId, pacienteNome, tipo) {
  const base = window.location.pathname.replace(/[^/]*$/, '') || '/';
  let url = window.location.origin + base + (base.endsWith('/') ? '' : '/') + 'prontuario.html?id=' + encodeURIComponent(pacienteId);
  if (tipo === 'cirurgia') url += '&tipo=cirurgia';
  window.location.href = url;
}

function showMessage(texto, tipo) {
  estadoMensagem = { texto, tipo: tipo || 'error' };
  const msg = document.getElementById('messageBox');
  if (msg) {
    msg.textContent = texto;
    msg.className = `message-box ${tipo === 'success' ? 'message-success' : 'message-error'}`;
    msg.classList.remove('hidden');
    setTimeout(() => { msg.classList.add('hidden'); }, 5000);
  }
}

function render(currentUser, view) {
  const app = document.getElementById('app');
  if (!app) return;

  const titulo = 'Foradini Ritmologia';
  const subtitulo = 'Portal médico';

  if (currentUser) {
    document.title = 'Foradini Ritmologia - Dashboard';
    app.innerHTML = viewHeader(titulo, subtitulo, true) + viewDashboard(currentUser);
    currentView = 'dashboard';
    initFlatpickrAgenda();
    initTimePickerAgenda();
    carregarBemVindo(currentUser.uid);
    verificarExpiracaoSenha(currentUser);
    carregarAgenda(currentUser.uid);
    carregarPreferenciasUsuario(currentUser.uid);
  } else if (view === 'register') {
    document.title = 'Foradini Ritmologia - Criar conta';
    app.innerHTML = viewHeader(titulo, subtitulo, false) + viewRegister(estadoMensagem.texto, estadoMensagem.tipo, estadoMensagem.senhaVazada, estadoFormCadastro);
    currentView = 'register';
  } else if (view === 'esqueci') {
    document.title = 'Foradini Ritmologia - Esqueceu a senha';
    app.innerHTML = viewHeader(titulo, subtitulo, false) + viewEsqueciSenha(estadoMensagem.texto, estadoMensagem.tipo);
    currentView = 'esqueci';
  } else {
    document.title = 'Foradini Ritmologia - Login';
    app.innerHTML = viewHeader(titulo, subtitulo, false) + viewLogin(estadoMensagem.texto, estadoMensagem.tipo);
    currentView = 'login';
  }
}

function attachEvents() {
  const app = document.getElementById('app');
  if (!app) return;

  document.addEventListener('paste', (e) => {
    const alvo = e.target;
    if (!alvo || !alvo.closest) return;
    if (alvo.type === 'password') return;
    if (alvo.tagName !== 'INPUT' && alvo.tagName !== 'TEXTAREA') return;
    const texto = (e.clipboardData?.getData?.('text') || '').trim();
    if (!pareceConteudoDeSenha(texto)) return;
    e.preventDefault();
    const form = alvo.closest('form');
    const campo = form?.querySelector('input[type="password"]');
    if (campo) campo.focus();
  });

  app.addEventListener('change', async (e) => {
    if (e.target.matches('#pacienteNomeSocial')) {
      const wrap = document.getElementById('pacienteNomeSocialWrap');
      if (wrap) wrap.classList.toggle('hidden', !e.target.checked);
      if (!e.target.checked) {
        const nomeSocial = document.getElementById('pacienteNomeSocialInput');
        const genero = document.getElementById('pacienteGenero');
        if (nomeSocial) nomeSocial.value = '';
        if (genero) genero.value = '';
      }
      return;
    }
    if (e.target.matches('#agendaRecorrente')) {
      const wrap = document.getElementById('agendaRecorrenciaWrap');
      if (wrap) wrap.classList.toggle('hidden', !e.target.checked);
      if (agendaDatePickerFim && !e.target.checked) agendaDatePickerFim.clear();
      return;
    }
    if (!e.target.matches('#lembreteAgendaEmail')) return;
    const user = auth.currentUser;
    if (!user) return;
    const ativo = e.target.checked;
    try {
      await db.collection('usuarios').doc(user.uid).update({
        lembreteAgendaEmail: ativo,
        atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
      });
      if (typeof showSuccessPopup === 'function') {
        showSuccessPopup(ativo ? 'Lembrete ativado. Você receberá um e-mail diário às 22h.' : 'Lembrete desativado.');
      }
    } catch (err) {
      e.target.checked = !ativo;
      alert('Erro ao salvar preferência: ' + (err.message || 'Tente novamente.'));
    }
  });

  app.addEventListener('submit', async (e) => {
    if (e.target.matches('#agendaForm')) {
      e.preventDefault();
      const form = e.target;
      const btn = document.getElementById('agendaSubmitBtn');
      const msgBox = document.getElementById('agendaModalMsg');
      const user = auth.currentUser;
      if (!user) return;
      const selectLocal = document.getElementById('agendaLocalSelect');
      const inputOutro = document.getElementById('agendaLocalOutro');
      const localVal = selectLocal?.value === '__outro__'
        ? (inputOutro?.value || '').trim()
        : (selectLocal?.value || '').trim();
      if (selectLocal?.value === '__outro__' && localVal) {
        await adicionarLocalSeNovo(localVal);
      }
      const dataISO = (form.agendaData?.value || '').trim();
      if (!dataISO) {
        if (msgBox) {
          msgBox.textContent = 'Selecione a data.';
          msgBox.className = 'message-box message-error';
          msgBox.classList.remove('hidden');
        }
        return;
      }
      const dados = {
        id: form.agendaId.value || null,
        tipo: form.agendaTipo.value,
        titulo: form.agendaTitulo.value,
        data: dataISO,
        hora: (form.agendaHora?.value || '08:00').trim().substring(0, 5),
        local: localVal || null,
        pacienteNome: form.agendaPaciente.value,
        observacoes: form.agendaObs.value
      };
      const recorrente = document.getElementById('agendaRecorrente')?.checked;
      const dataFim = (document.getElementById('agendaDataFim')?.value || '').trim();
      const frequencia = document.getElementById('agendaRecorrenciaFreq')?.value || 'semanal';

      if (recorrente && !dados.id) {
        if (!dataFim || !/^\d{4}-\d{2}-\d{2}$/.test(dataFim)) {
          if (msgBox) {
            msgBox.textContent = 'Informe até quando a repetição deve ocorrer.';
            msgBox.className = 'message-box message-error';
            msgBox.classList.remove('hidden');
          }
          return;
        }
      }

      if (btn) { btn.disabled = true; btn.textContent = 'Salvando...'; }
      if (msgBox) msgBox.classList.add('hidden');
      try {
        if (recorrente && !dados.id) {
          const qtd = await salvarAgendaRecorrente(dados, dataFim, frequencia, user.uid);
          fecharAgendaModal();
          carregarAgenda(user.uid);
          showSuccessPopup(`${qtd} atividade(s) criada(s) com sucesso!`);
        } else {
          await salvarAgenda(dados, user.uid);
          fecharAgendaModal();
          carregarAgenda(user.uid);
          showSuccessPopup('Atividade salva com sucesso!');
        }
      } catch (err) {
        if (msgBox) {
          msgBox.textContent = err.message || 'Erro ao salvar. Tente novamente.';
          msgBox.className = 'message-box message-error';
          msgBox.classList.remove('hidden');
        }
      }
      if (btn) { btn.disabled = false; btn.textContent = 'Salvar'; }
      return;
    }
    if (e.target.matches('#trocaSenhaForm')) {
      e.preventDefault();
      const senhaAtual = document.getElementById('trocaSenhaAtual')?.value || '';
      const senhaNova = document.getElementById('trocaSenhaNova')?.value || '';
      const senhaConf = document.getElementById('trocaSenhaConf')?.value || '';
      const btn = document.getElementById('trocaSenhaBtn');
      const msgBox = document.getElementById('trocaSenhaMsg');
      const modal = document.getElementById('trocaSenhaModal');

      function showTrocaMsg(t, tipo) {
        if (msgBox) {
          msgBox.textContent = t;
          msgBox.className = `message-box ${tipo === 'success' ? 'message-success' : 'message-error'}`;
          msgBox.classList.remove('hidden');
        }
      }

      if (senhaNova !== senhaConf) {
        showTrocaMsg('As senhas não coincidem.');
        return;
      }
      const erro = validarSenha(senhaNova);
      if (erro) {
        showTrocaMsg(erro);
        return;
      }
      const vazamento = await senhaEmVazamento(senhaNova);
      if (vazamento.comprometida) {
        showTrocaMsg('Esta senha foi exposta em vazamentos. Escolha outra.');
        return;
      }
      const lastHash = modal?.dataset?.lastHash || '';
      if (lastHash) {
        const novoHash = await hashSha1(senhaNova);
        if (novoHash === lastHash) {
          showTrocaMsg('A nova senha não pode ser igual à anterior.');
          return;
        }
      }

      if (btn) { btn.disabled = true; btn.textContent = 'Atualizando...'; }

      try {
        const cred = firebase.auth.EmailAuthProvider.credential(auth.currentUser.email, senhaAtual);
        await auth.currentUser.reauthenticateWithCredential(cred);
        await auth.currentUser.updatePassword(senhaNova);

        const novoHash = await hashSha1(senhaNova);
        await db.collection('usuarios').doc(auth.currentUser.uid).update({
          lastPasswordChange: firebase.firestore.FieldValue.serverTimestamp(),
          lastPasswordHash: novoHash,
          atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
        });

        showTrocaMsg('Senha atualizada com sucesso!', 'success');
        if (modal) modal.classList.add('hidden');
        const content = document.getElementById('dashboardContent');
        if (content) content.style.opacity = '1';
      } catch (err) {
        const msgs = {
          'auth/wrong-password': 'Senha atual incorreta.',
          'auth/invalid-credential': 'Senha atual incorreta.',
          'auth/weak-password': 'Senha muito fraca.',
          'auth/requires-recent-login': 'Sessão expirada. Faça login novamente.'
        };
        showTrocaMsg(msgs[err.code] || err.message || 'Erro ao atualizar.');
      }
      if (btn) { btn.disabled = false; btn.textContent = 'Atualizar senha'; }
      return;
    }
    if (e.target.matches('#registerForm')) {
      e.preventDefault();
      console.log('[Cadastro] Formulário enviado');
      const nomeCompleto = document.getElementById('regNome')?.value || '';
      const crm = document.getElementById('regCrm')?.value || '';
      const dataNascimento = document.getElementById('regDataNasc')?.value || null;
      const telefone = document.getElementById('regTelefone')?.value || '';
      const email = document.getElementById('regEmail')?.value || '';
      const senha = document.getElementById('regSenha')?.value || '';
      const senhaConfirm = document.getElementById('regSenhaConf')?.value || '';
      const registerBtn = document.getElementById('registerBtn');
      const messageBox = document.getElementById('messageBox');

      if (registerBtn) { registerBtn.disabled = true; registerBtn.textContent = 'Cadastrando...'; }
      if (messageBox) messageBox.classList.add('hidden');

      try {
        await cadastrarUsuario({ nomeCompleto, crm, dataNascimento, telefone, email, senha, senhaConfirm });
        console.log('[Cadastro] Sucesso');
        await auth.signOut();
        showSuccessPopup('Cadastro concluído com sucesso! Faça login com seu e-mail e senha.', () => {
          estadoMensagem = { texto: '', tipo: 'error' };
          estadoFormCadastro = null;
          render(null, 'login');
        });
      } catch (error) {
        console.error('[Cadastro] Erro:', error.code || 'sem código', error.message, error);
        if (registerBtn) { registerBtn.disabled = false; registerBtn.textContent = 'Cadastrar'; }
        const msgs = {
          'senha-vazada': 'Cadastro não concluído. Esta senha foi exposta em vazamentos de dados (dark web). Escolha outra senha por segurança.',
          'auth/email-already-in-use': 'Este e-mail já está em uso.',
          'auth/invalid-email': 'E-mail inválido.',
          'auth/weak-password': 'Senha muito fraca. Use letras, números e no mínimo 8 caracteres.',
          'auth/network-request-failed': 'Erro de conexão. Verifique sua internet.',
          'permission-denied': 'Sem permissão para gravar no Firestore. Execute: firebase deploy --only firestore',
          'unavailable': 'Firestore indisponível. Verifique a conexão e o projeto Firebase.',
          'functions/not-found': 'Função de cadastro não encontrada. Faça deploy: firebase deploy --only functions'
        };
        const msg = msgs[error.code] || error.message || 'Erro ao cadastrar. Tente novamente.';
        estadoMensagem = {
          texto: msg,
          tipo: 'error',
          senhaVazada: error.code === 'senha-vazada'
        };
        estadoFormCadastro = error.code === 'senha-vazada' ? {
          nomeCompleto,
          dataNascimento: dataNascimento || '',
          crm,
          telefone,
          email
        } : null;
        render(null, 'register');
      }
      return;
    }
    if (e.target.matches('#cadastrarPacienteForm')) {
      e.preventDefault();
      const form = e.target;
      const idEdicao = (form.pacienteIdEdicao?.value || '').trim();
      const isEdicao = !!idEdicao;
      const nome = (form.pacienteNome?.value || '').trim();
      const dataNascimentoRaw = (form.pacienteDataNasc?.value || '').trim();
      const sexo = (form.pacienteSexo?.value || '').trim() || null;
      const useNomeSocial = !!(form.pacienteNomeSocial?.checked);
      const nomeSocial = useNomeSocial ? (form.pacienteNomeSocialInput?.value || '').trim() || null : null;
      const genero = useNomeSocial ? (form.pacienteGenero?.value || '').trim() || null : null;
      const telefone = (form.pacienteTelefone?.value || '').trim();
      const email = (form.pacienteEmail?.value || '').trim().toLowerCase();
      const msgBox = document.getElementById('cadastrarPacienteMsg');
      const btn = document.getElementById('cadastrarPacienteBtn');
      if (!nome) {
        if (msgBox) { msgBox.textContent = 'Informe o nome completo.'; msgBox.className = 'message-box message-error'; msgBox.classList.remove('hidden'); }
        return;
      }
      const dataNascimentoISO = dataNascimentoRaw.includes('/')
        ? parseDataBr(dataNascimentoRaw)
        : (dataNascimentoRaw && /^\d{4}-\d{2}-\d{2}$/.test(dataNascimentoRaw) ? dataNascimentoRaw : null);
      if (!dataNascimentoISO) {
        if (msgBox) { msgBox.textContent = 'Informe a data de nascimento (dd/mm/aaaa).'; msgBox.className = 'message-box message-error'; msgBox.classList.remove('hidden'); }
        return;
      }
      if (btn) { btn.disabled = true; btn.textContent = isEdicao ? 'Atualizando...' : 'Cadastrando...'; }
      if (msgBox) msgBox.classList.add('hidden');
      try {
        if (isEdicao) {
          await db.collection('pacientes').doc(idEdicao).update({
            nome,
            dataNascimento: dataNascimentoISO,
            sexo: sexo,
            nomeSocial: nomeSocial,
            genero: genero,
            telefone: telefone || null,
            email: email || null,
            atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
          });
          fecharCadastrarPacienteModal();
          carregarPacientesParaBusca();
          showSuccessPopup('Cadastro atualizado com sucesso!');
        } else {
          const numeroProntuario = await gerarProximoNumeroProntuario();
          const idProntuario = formatarNumeroProntuario(numeroProntuario);
          await db.collection('pacientes').doc(idProntuario).set({
            numeroProntuario: numeroProntuario,
            nome,
            dataNascimento: dataNascimentoISO,
            sexo: sexo,
            nomeSocial: nomeSocial,
            genero: genero,
            telefone: telefone || null,
            email: email || null,
            criadoEm: firebase.firestore.FieldValue.serverTimestamp()
          });
          fecharCadastrarPacienteModal();
          carregarPacientesParaBusca();
          mostrarModalPacienteCadastrado(idProntuario, nome);
        }
      } catch (err) {
        if (msgBox) {
          msgBox.textContent = err.message || 'Erro ao cadastrar. Tente novamente.';
          msgBox.className = 'message-box message-error';
          msgBox.classList.remove('hidden');
        }
      }
      if (btn) { btn.disabled = false; btn.textContent = isEdicao ? 'Atualizar' : 'Cadastrar'; }
      return;
    }
    if (e.target.matches('#esqueciForm')) {
      e.preventDefault();
      const email = (document.getElementById('resetEmail')?.value || '').trim().toLowerCase();
      const esqueciBtn = document.getElementById('esqueciBtn');
      const messageBox = document.getElementById('messageBox');

      if (!email) {
        showMessage('Informe seu e-mail.');
        return;
      }
      if (esqueciBtn) { esqueciBtn.disabled = true; esqueciBtn.textContent = 'Enviando...'; }
      if (messageBox) messageBox.classList.add('hidden');

      try {
        const dir = (window.location.pathname.replace(/[^/]*$/, '') || '/');
        const resetUrl = window.location.origin + dir + (dir.endsWith('/') ? '' : '/') + 'reset.html';
        let ok = false;
        try {
          const fn = firebase.app().functions('us-central1').httpsCallable('enviarEmailResetSenha');
          const res = await fn({ email, resetUrl });
          ok = res?.data?.sucesso;
          if (!ok && res?.data?.mensagem) throw new Error(res.data.mensagem);
        } catch (fnErr) {
          await auth.sendPasswordResetEmail(email, { url: resetUrl, handleCodeInApp: false });
          ok = true;
        }
        if (ok) {
          estadoMensagem = { texto: 'Se o e-mail existir em nossa base, você receberá um link para redefinir sua senha. Verifique sua caixa de entrada e spam.', tipo: 'success' };
          render(null, 'esqueci');
        }
      } catch (error) {
        if (esqueciBtn) { esqueciBtn.disabled = false; esqueciBtn.textContent = 'Enviar link de redefinição'; }
        const msgs = {
          'auth/invalid-email': 'E-mail inválido.',
          'auth/user-not-found': 'Nenhuma conta encontrada com este e-mail.',
          'auth/network-request-failed': 'Erro de conexão. Verifique sua internet.'
        };
        showMessage(msgs[error.code] || error.message || 'Erro ao enviar. Tente novamente.');
      }
      return;
    }
    if (!e.target.matches('#loginForm')) return;
    e.preventDefault();
    console.log('[Login] Tentativa de login');
    const email = document.getElementById('email')?.value || '';
    const password = document.getElementById('password')?.value || '';
    const submitBtn = document.getElementById('submitBtn');
    const messageBox = document.getElementById('messageBox');

    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Entrando...'; }
    if (messageBox) messageBox.classList.add('hidden');

    try {
      await fazerLogin(email, password);
      console.log('[Login] Sucesso');
      estadoMensagem = { texto: 'Login realizado com sucesso!', tipo: 'success' };
      render(auth.currentUser);
    } catch (error) {
      console.error('[Login] Erro:', error.code || 'sem código', error.message, error);
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Entrar'; }
      const msgs = {
        'auth/user-not-found': 'Nenhuma conta encontrada com este e-mail. Crie uma conta primeiro.',
        'auth/wrong-password': 'Senha incorreta. Tente novamente.',
        'auth/invalid-email': 'E-mail inválido.',
        'auth/invalid-credential': 'E-mail ou senha incorretos. Verifique suas credenciais e tente novamente.',
        'auth/operation-not-allowed': 'Login por e-mail/senha não está habilitado. Contate o administrador.',
        'auth/too-many-requests': 'Muitas tentativas. Tente novamente mais tarde.',
        'auth/network-request-failed': 'Erro de conexão. Verifique sua internet e tente novamente.'
      };
      const msg = msgs[error?.code] || error?.message || 'Erro ao fazer login. Tente novamente.';
      estadoMensagem = { texto: msg, tipo: 'error' };
      render(null, 'login');
      const emailInput = document.getElementById('email');
      if (emailInput && email) emailInput.value = email;
    }
  });

  app.addEventListener('input', (e) => {
    if (e.target.id === 'pacienteBuscaInput') {
      filtrarPacientesNaBusca((e.target.value || '').trim());
      return;
    }
    if (e.target.id === 'atendimentoBuscaInput') {
      filtrarAtendimentosNaBusca((e.target.value || '').trim());
      return;
    }
    if (e.target.id === 'cirurgiaBuscaInput') {
      filtrarCirurgiasNaBusca((e.target.value || '').trim());
      return;
    }
    if (e.target.id === 'solicitarCirurgiaBuscaInput') {
      filtrarSolicitarCirurgiaNaBusca((e.target.value || '').trim());
      return;
    }
    if (e.target.id === 'pacienteTelefone') {
      let v = e.target.value.replace(/\D/g, '').slice(0, 11);
      if (v.length <= 2) v = v ? '(' + v : '';
      else if (v.length <= 7) v = '(' + v.slice(0, 2) + ') ' + v.slice(2);
      else v = '(' + v.slice(0, 2) + ') ' + v.slice(2, 7) + '-' + v.slice(7);
      e.target.value = v;
      return;
    }
    if (e.target.id === 'regCrm') {
      let v = e.target.value.toUpperCase().replace(/[^\d/A-Z]/g, '');
      if (v.includes('/')) {
        const [num, uf] = v.split('/');
        const numClean = (num || '').replace(/\D/g, '').slice(0, 7);
        const ufClean = (uf || '').replace(/[^A-Z]/g, '').slice(0, 2);
        e.target.value = numClean + (ufClean || numClean ? '/' : '') + ufClean;
      } else {
        const digits = v.replace(/\D/g, '').slice(0, 7);
        const letters = v.replace(/[^A-Z]/g, '').slice(0, 2);
        e.target.value = digits + (letters ? '/' + letters : '');
      }
    }
    if (e.target.id === 'regTelefone') {
      let v = e.target.value.replace(/\D/g, '').slice(0, 11);
      if (v.length <= 2) v = v ? '(' + v : '';
      else if (v.length <= 7) v = '(' + v.slice(0, 2) + ') ' + v.slice(2);
      else v = '(' + v.slice(0, 2) + ') ' + v.slice(2, 7) + '-' + v.slice(7);
      e.target.value = v;
    }
    if (e.target.id === 'regDataNasc') {
      let v = e.target.value.replace(/\D/g, '').slice(0, 8);
      if (v.length > 2) v = v.slice(0, 2) + '/' + v.slice(2);
      if (v.length > 5) v = v.slice(0, 5) + '/' + v.slice(5, 9);
      e.target.value = v;
    }
  });

  app.addEventListener('click', async (e) => {
    const pacienteItem = e.target.closest('.paciente-item');
    if (pacienteItem) {
      const id = pacienteItem.dataset.id;
      const nome = pacienteItem.dataset.nome || '';
      if (pacienteItem.classList.contains('paciente-item-atendimento')) {
        const wrap = document.getElementById('atendimentoListaWrap');
        const lista = document.getElementById('atendimentoLista');
        if (wrap && lista) {
          lista.innerHTML = '<p class="modulo-lista-empty">Nenhum atendimento registrado. Clique em "Novo atendimento" para iniciar.</p>' +
            '<button type="button" data-action="abrir-prontuario-atendimento" data-id="' + escaparAttr(id) + '" data-nome="' + escaparAttr(nome) + '" class="btn-primary">Novo atendimento</button>';
          wrap.classList.remove('hidden');
        }
        return;
      }
      if (pacienteItem.classList.contains('paciente-item-cirurgia')) {
        const wrap = document.getElementById('cirurgiaListaWrap');
        const lista = document.getElementById('cirurgiaLista');
        if (wrap && lista) {
          lista.innerHTML = '<p class="modulo-lista-empty">Nenhum procedimento registrado. Clique em "Novo procedimento cirúrgico" para iniciar.</p>' +
            '<button type="button" data-action="abrir-prontuario-cirurgia" data-id="' + escaparAttr(id) + '" data-nome="' + escaparAttr(nome) + '" class="btn-primary">Novo procedimento cirúrgico</button>';
          wrap.classList.remove('hidden');
        }
        return;
      }
      if (pacienteItem.classList.contains('paciente-item-solicitar-cirurgia')) {
        if (typeof carregarSolicitarCirurgiaPaciente === 'function') {
          carregarSolicitarCirurgiaPaciente(id);
        }
        return;
      }
      pacienteSelecionadoParaOpcoes = { id, nome };
      const modal = document.getElementById('pacienteOpcoesModal');
      const titulo = document.getElementById('pacienteOpcoesTitulo');
      if (modal) {
        if (titulo) titulo.textContent = 'Opções do paciente';
        modal.classList.remove('hidden');
      }
      return;
    }
    const link = e.target.closest('a[data-action]');
    if (link) {
      e.preventDefault();
      const action = link.dataset.action;
      if (action === 'ir-cadastro') {
        estadoMensagem = { texto: '', tipo: 'error' };
        estadoFormCadastro = null;
        render(null, 'register');
      }
      if (action === 'ir-login') {
        estadoMensagem = { texto: '', tipo: 'error' };
        render(null, 'login');
      }
      if (action === 'ir-esqueci-senha') {
        estadoMensagem = { texto: '', tipo: 'error' };
        render(null, 'esqueci');
      }
    }
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'nova-atividade') {
      const hoje = new Date();
      const dataHoje = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
      abrirAgendaModal({ data: dataHoje });
    }
    if (action === 'enviar-agenda-whatsapp') {
      const user = auth.currentUser;
      if (!user) return;
      const btn = e.target.closest('[data-action="enviar-agenda-whatsapp"]');
      if (btn) btn.disabled = true;
      try {
        const agora = new Date();
        const h = agora.getHours();
        let data1Str, data2Str;
        if (h >= 18) {
          const d1 = new Date(agora); d1.setDate(d1.getDate() + 1);
          const d2 = new Date(agora); d2.setDate(d2.getDate() + 2);
          data1Str = d1.toISOString().slice(0, 10);
          data2Str = d2.toISOString().slice(0, 10);
        } else {
          const d1 = new Date(agora);
          const d2 = new Date(agora); d2.setDate(d2.getDate() + 1);
          data1Str = d1.toISOString().slice(0, 10);
          data2Str = d2.toISOString().slice(0, 10);
        }
        const [itens1, itens2] = await Promise.all([
          listarAgendaPorData(user.uid, data1Str),
          listarAgendaPorData(user.uid, data2Str)
        ]);
        const msg = formatarAgendaMultiplosDiasParaWhatsApp(
          [{ dataStr: data1Str, itens: itens1 }, { dataStr: data2Str, itens: itens2 }]
        );
        const url = 'https://api.whatsapp.com/send?text=' + encodeURIComponent(msg);
        window.open(url, '_blank', 'noopener');
      } catch (err) {
        alert('Erro ao preparar agenda: ' + (err.message || 'Tente novamente.'));
      }
      if (btn) btn.disabled = false;
    }
    if (action === 'fechar-agenda-modal') {
      fecharAgendaModal();
    }
    if (action === 'fechar-cadastrar-paciente-modal') {
      fecharCadastrarPacienteModal();
    }
    if (action === 'fechar-paciente-cadastrado-modal') {
      fecharModalPacienteCadastrado();
    }
    if (action === 'paciente-iniciar-atendimento') {
      fecharModalPacienteCadastrado();
      if (ultimoPacienteCadastrado) {
        abrirProntuarioEmNovaJanela(ultimoPacienteCadastrado.prontuario, ultimoPacienteCadastrado.nome, 'atendimento');
      }
    }
    if (action === 'paciente-procedimento-cirurgico') {
      fecharModalPacienteCadastrado();
      if (ultimoPacienteCadastrado) {
        document.querySelectorAll('.sidebar-item').forEach(el => el.classList.remove('active'));
        document.querySelector('[data-panel="cirurgia"]')?.classList.add('active');
        document.querySelectorAll('.layout-panel').forEach(p => {
          const isTarget = p.id === 'cirurgiaPanel';
          p.classList.toggle('active', isTarget);
          p.setAttribute('aria-hidden', !isTarget);
        });
        carregarCirurgiasParaBusca();
        setTimeout(() => {
          const input = document.getElementById('cirurgiaBuscaInput');
          if (input) { input.value = ultimoPacienteCadastrado.nome; filtrarCirurgiasNaBusca(ultimoPacienteCadastrado.nome); }
        }, 100);
        abrirProntuarioEmNovaJanela(ultimoPacienteCadastrado.prontuario, ultimoPacienteCadastrado.nome, 'cirurgia');
      }
    }
    if (action === 'fechar-paciente-opcoes-modal') {
      const modal = document.getElementById('pacienteOpcoesModal');
      if (modal) modal.classList.add('hidden');
      pacienteSelecionadoParaOpcoes = null;
    }
    if (action === 'paciente-atualizar-cadastro') {
      const modal = document.getElementById('pacienteOpcoesModal');
      if (modal) modal.classList.add('hidden');
      const sel = pacienteSelecionadoParaOpcoes;
      pacienteSelecionadoParaOpcoes = null;
      if (sel?.id && typeof obterPacientePorId === 'function' && typeof abrirModalEditarPaciente === 'function') {
        const paciente = await obterPacientePorId(sel.id);
        if (paciente) abrirModalEditarPaciente(paciente);
      } else if (sel) {
        abrirModalCadastrarPaciente({ nome: sel.nome });
      }
    }
    if (action === 'paciente-atendimento') {
      const modal = document.getElementById('pacienteOpcoesModal');
      if (modal) modal.classList.add('hidden');
      if (pacienteSelecionadoParaOpcoes) {
        abrirProntuarioEmNovaJanela(pacienteSelecionadoParaOpcoes.id, pacienteSelecionadoParaOpcoes.nome, 'atendimento');
      }
      pacienteSelecionadoParaOpcoes = null;
    }
    if (action === 'paciente-cirurgia') {
      const modal = document.getElementById('pacienteOpcoesModal');
      if (modal) modal.classList.add('hidden');
      if (pacienteSelecionadoParaOpcoes) {
        document.querySelectorAll('.sidebar-item').forEach(el => el.classList.remove('active'));
        document.querySelector('[data-panel="cirurgia"]')?.classList.add('active');
        document.querySelectorAll('.layout-panel').forEach(p => {
          const isTarget = p.id === 'cirurgiaPanel';
          p.classList.toggle('active', isTarget);
          p.setAttribute('aria-hidden', !isTarget);
        });
        carregarCirurgiasParaBusca();
        setTimeout(() => {
          const input = document.getElementById('cirurgiaBuscaInput');
          if (input) { input.value = pacienteSelecionadoParaOpcoes.nome; filtrarCirurgiasNaBusca(pacienteSelecionadoParaOpcoes.nome); }
        }, 100);
        abrirProntuarioEmNovaJanela(pacienteSelecionadoParaOpcoes.id, pacienteSelecionadoParaOpcoes.nome, 'cirurgia');
      }
      pacienteSelecionadoParaOpcoes = null;
    }
    if (action === 'fechar-paciente-resumo-modal') {
      const modal = document.getElementById('pacienteResumoModal');
      if (modal) modal.classList.add('hidden');
    }
    if (action === 'paciente-ver-resumo-caso' || action === 'paciente-ver-resumo-ultimo') {
      const pacienteId = pacienteSelecionadoParaOpcoes?.id;
      const pacienteNome = pacienteSelecionadoParaOpcoes?.nome || '';
      const modal = document.getElementById('pacienteResumoModal');
      const tituloEl = document.getElementById('pacienteResumoTitulo');
      const conteudoEl = document.getElementById('pacienteResumoConteudo');
      const vazioEl = document.getElementById('pacienteResumoVazio');
      if (!pacienteId || !modal || !conteudoEl) return;
      const opcoesModal = document.getElementById('pacienteOpcoesModal');
      if (opcoesModal) opcoesModal.classList.add('hidden');
      if (tituloEl) tituloEl.textContent = action === 'paciente-ver-resumo-caso' ? 'Resumo do caso' : 'Resumo do último atendimento';
      conteudoEl.classList.add('hidden');
      conteudoEl.textContent = '';
      if (vazioEl) vazioEl.classList.add('hidden');
      modal.classList.remove('hidden');
      try {
        const snap = await db.collection('pacientes').doc(pacienteId).collection('atendimentos')
          .orderBy('criadoEm', 'desc').limit(1).get();
        if (snap.empty) {
          if (vazioEl) vazioEl.classList.remove('hidden');
        } else {
          const att = snap.docs[0].data();
          const texto = action === 'paciente-ver-resumo-caso'
            ? (att.resumoCaso || '')
            : (att.resumoReferencia || att.resumoCaso || '');
          if (texto.trim()) {
            conteudoEl.textContent = texto;
            conteudoEl.classList.remove('hidden');
          } else {
            if (vazioEl) {
              vazioEl.textContent = action === 'paciente-ver-resumo-caso'
                ? 'Nenhum resumo do caso registrado no último atendimento.'
                : 'Nenhum resumo de referência registrado no último atendimento.';
              vazioEl.classList.remove('hidden');
            }
          }
        }
      } catch (err) {
        if (conteudoEl) {
          conteudoEl.textContent = 'Erro ao carregar: ' + (err.message || 'Tente novamente.');
          conteudoEl.classList.remove('hidden');
        }
      }
    }
    if (action === 'editar-atividade') {
      const id = e.target.closest('[data-action="editar-atividade"]')?.dataset.id;
      if (id) {
        const item = await obterAgendaPorId(id);
        if (item) abrirAgendaModal(item);
      }
    }
    if (action === 'excluir-atividade') {
      const id = e.target.closest('[data-action="excluir-atividade"]')?.dataset.id;
      if (id && confirm('Excluir esta atividade?')) {
        try {
          await excluirAgenda(id);
          carregarAgenda(auth.currentUser?.uid);
          showSuccessPopup('Atividade excluída.');
        } catch (err) {
          alert('Erro ao excluir: ' + (err.message || 'Tente novamente.'));
        }
      }
    }
    if (action === 'menu-item') {
      const panelId = e.target.closest('[data-action="menu-item"]')?.dataset.panel;
      if (!panelId) return;
      document.querySelectorAll('.sidebar-item').forEach(el => el.classList.remove('active'));
      e.target.closest('.sidebar-item')?.classList.add('active');
      document.querySelectorAll('.layout-panel').forEach(p => {
        const isTarget =
          (panelId === 'dashboard' && p.id === 'dashboardContent') ||
          (panelId === 'paciente' && p.id === 'pacientePanel') ||
          (panelId === 'atendimento' && p.id === 'atendimentoPanel') ||
          (panelId === 'solicitarCirurgia' && p.id === 'solicitarCirurgiaPanel') ||
          (panelId === 'cirurgia' && p.id === 'cirurgiaPanel') ||
          (panelId === 'crm' && p.id === 'crmPanel');
        p.classList.toggle('active', isTarget);
        p.setAttribute('aria-hidden', !isTarget);
      });
      if (panelId === 'paciente') carregarPacientesParaBusca();
      if (panelId === 'atendimento') carregarAtendimentosParaBusca();
      if (panelId === 'solicitarCirurgia') carregarSolicitarCirurgiaParaBusca();
      if (panelId === 'cirurgia') carregarCirurgiasParaBusca();
      if (panelId === 'crm') carregarLembretesCrm();
    }
    if (action === 'abrir-prontuario-atendimento') {
      const btn = e.target.closest('[data-action="abrir-prontuario-atendimento"]');
      if (btn) abrirProntuarioEmNovaJanela(btn.dataset.id, btn.dataset.nome, 'atendimento');
    }
    if (action === 'abrir-prontuario-cirurgia') {
      const btn = e.target.closest('[data-action="abrir-prontuario-cirurgia"]');
      if (btn) abrirProntuarioEmNovaJanela(btn.dataset.id, btn.dataset.nome, 'cirurgia');
    }
    if (action === 'cadastrar-paciente') {
      abrirModalCadastrarPaciente();
    }
    if (action === 'logout') {
      auth.signOut();
      render(null, 'login');
    }
    if (action === 'gerar-relatorio') {
      const btn = e.target.closest('[data-action="gerar-relatorio"]');
      const status = document.getElementById('relatorioStatus');
      if (!btn || !status) return;
      btn.disabled = true;
      status.classList.remove('hidden');
      status.textContent = 'Buscando dados...';
      status.className = 'relatorio-status';
      try {
        const { html } = await gerarRelatorioPacientes();
        imprimirRelatorio(html);
        status.textContent = 'Relatório gerado. Use Ctrl+P para salvar como PDF.';
        status.className = 'relatorio-status success';
      } catch (err) {
        status.textContent = 'Erro: ' + (err.message || 'Falha ao gerar relatório.');
        status.className = 'relatorio-status error';
      }
      btn.disabled = false;
    }
  });
}

// ========== Desconexão por inatividade (10 minutos) ==========

const INATIVIDADE_MS = 10 * 60 * 1000; // 10 minutos
let inactivityTimer = null;
let inactivityListenersAttached = false;

function resetInactivityTimer() {
  if (!auth.currentUser) return;
  clearTimeout(inactivityTimer);
  inactivityTimer = setTimeout(() => {
    auth.signOut();
    if (typeof showSuccessPopup === 'function') {
      showSuccessPopup('Sessão encerrada por inatividade (10 min). Faça login novamente.');
    }
  }, INATIVIDADE_MS);
}

function setupInactivityLogout() {
  if (inactivityListenersAttached) return;
  inactivityListenersAttached = true;
  resetInactivityTimer();
  ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'].forEach(ev => {
    document.addEventListener(ev, resetInactivityTimer, { passive: true });
  });
}

function teardownInactivityLogout() {
  if (!inactivityListenersAttached) return;
  inactivityListenersAttached = false;
  clearTimeout(inactivityTimer);
  inactivityTimer = null;
  ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'].forEach(ev => {
    document.removeEventListener(ev, resetInactivityTimer);
  });
}

// ========== Inicialização ==========
// Aguarda restauração da sessão (evita "sessão não existe" em hosts lentos como W3 ao voltar na navegação)
let timeoutAuthRestauracao = null;
function cancelarTimeoutAuth() {
  if (timeoutAuthRestauracao) {
    clearTimeout(timeoutAuthRestauracao);
    timeoutAuthRestauracao = null;
  }
}

attachEvents();
auth.onAuthStateChanged((user) => {
  if (user) {
    cancelarTimeoutAuth();
    render(user);
    setupInactivityLogout();
    const params = new URLSearchParams(window.location.search);
    const panel = params.get('panel');
    const pacienteId = params.get('pacienteId');
    if (panel === 'solicitarCirurgia') {
      document.querySelectorAll('.sidebar-item').forEach(el => el.classList.remove('active'));
      document.querySelector('[data-panel="solicitarCirurgia"]')?.classList.add('active');
      document.querySelectorAll('.layout-panel').forEach(p => {
        const isTarget = p.id === 'solicitarCirurgiaPanel';
        p.classList.toggle('active', isTarget);
        p.setAttribute('aria-hidden', !isTarget);
      });
      carregarSolicitarCirurgiaParaBusca();
      if (pacienteId && typeof carregarSolicitarCirurgiaPaciente === 'function') {
        carregarSolicitarCirurgiaPaciente(pacienteId);
      }
      if (window.history && window.history.replaceState) {
        const cleanUrl = window.location.origin + window.location.pathname + window.location.hash;
        window.history.replaceState({}, '', cleanUrl);
      }
    }
  } else {
    if (!timeoutAuthRestauracao) {
      timeoutAuthRestauracao = setTimeout(() => {
        timeoutAuthRestauracao = null;
        if (!auth.currentUser) {
          teardownInactivityLogout();
          const v = ['register', 'esqueci'].includes(currentView) ? currentView : 'login';
          render(null, v);
        }
      }, 1500);
    }
  }
});
