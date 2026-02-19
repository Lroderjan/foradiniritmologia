/**
 * Página de redefinição de senha
 * Recebe oobCode da URL (enviada por email pelo Firebase)
 * Exige confirmação da data de nascimento antes de definir nova senha
 */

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

function parseDataBr(dataStr) {
  if (!dataStr || !/^\d{2}\/\d{2}\/\d{4}$/.test(dataStr.trim())) return null;
  const [dd, mm, aaaa] = dataStr.split('/').map(Number);
  if (dd < 1 || dd > 31 || mm < 1 || mm > 12 || aaaa < 1900 || aaaa > 2100) return null;
  return `${aaaa}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

function getOobCode() {
  const params = new URLSearchParams(window.location.search);
  return params.get('oobCode') || params.get('oobcode');
}

function escaparHtml(s) {
  if (s == null || s === '') return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderErro(msg) {
  document.getElementById('resetContent').innerHTML = `
    <div class="card">
      <div class="card-body">
        <p class="message-box message-error">${escaparHtml(msg)}</p>
        <a href="index.html" class="btn-primary" style="display:inline-block;text-align:center;margin-top:1rem;text-decoration:none">Voltar ao login</a>
      </div>
    </div>
  `;
}

function renderForm(email, msg, tipo) {
  const msgClass = tipo === 'success' ? 'message-box message-success' : 'message-box message-error';
  const msgHtml = msg
    ? `<div id="resetMessageBox" class="${msgClass}">${escaparHtml(msg)}</div>`
    : '<div id="resetMessageBox" class="message-box hidden"></div>';

  document.getElementById('resetContent').innerHTML = `
    <div class="card">
      <div class="card-body">
        <h2 class="login-title">Confirmar identidade</h2>
        <p class="login-subtitle">Para redefinir sua senha, confirme sua data de nascimento (formato dd/mm/aaaa).</p>
        <p class="form-hint" style="margin-bottom:1rem;">E-mail: <strong>${escaparHtml(email)}</strong></p>
        <form id="resetForm">
          <div class="form-group">
            <label for="resetDataNasc" class="form-label">Data de nascimento</label>
            <input type="text" id="resetDataNasc" name="dataNascimento" required placeholder="dd/mm/aaaa" class="form-input" maxlength="10" inputmode="numeric" autocomplete="bday" />
          </div>
          <div class="form-group">
            <label for="resetSenha" class="form-label">Nova senha</label>
            <input type="password" id="resetSenha" name="senha" required placeholder="••••••••" class="form-input" minlength="8" autocomplete="new-password" />
            <p class="form-hint">Mínimo 8 caracteres, maiúscula, minúscula, número e caractere especial (!@#$%^&* etc.).</p>
          </div>
          <div class="form-group">
            <label for="resetSenhaConf" class="form-label">Confirmar nova senha</label>
            <input type="password" id="resetSenhaConf" name="senhaConf" required placeholder="••••••••" class="form-input" minlength="8" autocomplete="new-password" />
          </div>
          <div class="form-group">
            <button type="submit" id="resetSubmitBtn" class="btn-primary">Redefinir senha</button>
          </div>
        </form>
        ${msgHtml}
      </div>
      <div class="card-footer">
        <p class="footer-note">O link expira em 1 hora. Após redefinir, use a nova senha para fazer login.</p>
      </div>
    </div>
  `;

  const input = document.getElementById('resetDataNasc');
  if (input) {
    input.addEventListener('input', (e) => {
      let v = e.target.value.replace(/\D/g, '').slice(0, 8);
      if (v.length > 2) v = v.slice(0, 2) + '/' + v.slice(2);
      if (v.length > 5) v = v.slice(0, 5) + '/' + v.slice(5, 9);
      e.target.value = v;
    });
  }

  document.getElementById('resetForm').addEventListener('submit', onSubmit);
}

function onPasteProtegerSenha(e) {
  const alvo = e.target;
  if (!alvo || alvo.type === 'password') return;
  if (alvo.tagName !== 'INPUT' && alvo.tagName !== 'TEXTAREA') return;
  const texto = (e.clipboardData?.getData?.('text') || '').trim();
  if (!pareceConteudoDeSenha(texto)) return;
  e.preventDefault();
  const pw = document.getElementById('resetSenha');
  if (pw) pw.focus();
}

function renderSucesso() {
  document.getElementById('resetContent').innerHTML = `
    <div class="card">
      <div class="card-body">
        <div class="message-box message-success">Senha redefinida com sucesso! Sua senha anterior foi invalidada. Redirecionando ao login...</div>
        <a href="index.html" id="resetGoLogin" class="btn-primary" style="display:inline-block;text-align:center;margin-top:1rem;text-decoration:none">Ir para login</a>
      </div>
    </div>
  `;
  setTimeout(() => {
    window.location.href = 'index.html';
  }, 3000);
}

async function onSubmit(e) {
  e.preventDefault();
  const oobCode = getOobCode();
  const dataNascimento = document.getElementById('resetDataNasc')?.value || '';
  const senha = document.getElementById('resetSenha')?.value || '';
  const senhaConf = document.getElementById('resetSenhaConf')?.value || '';
  const btn = document.getElementById('resetSubmitBtn');
  const msgBox = document.getElementById('resetMessageBox');

  function showMsg(texto, tipo) {
    if (msgBox) {
      msgBox.textContent = texto;
      msgBox.className = `message-box ${tipo === 'success' ? 'message-success' : 'message-error'}`;
      msgBox.classList.remove('hidden');
    }
  }

  if (senha !== senhaConf) {
    showMsg('As senhas não coincidem.');
    return;
  }

  const erroSenha = validarSenha(senha);
  if (erroSenha) {
    showMsg(erroSenha);
    return;
  }
  const vazamento = await senhaEmVazamento(senha);
  if (vazamento.comprometida) {
    showMsg('Esta senha foi exposta em vazamentos de dados. Escolha outra senha.');
    return;
  }

  const dataFormatada = parseDataBr(dataNascimento.trim());
  if (!dataFormatada) {
    showMsg('Data de nascimento inválida. Use o formato dd/mm/aaaa.');
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = 'Redefinindo...'; }

  try {
    const info = await auth.checkActionCode(oobCode);
    const email = info.data?.email || '';
    const emailKey = email.replace(/\./g, '_').replace(/@/g, '_at_');

    const doc = await db.collection('usuarios_email').doc(emailKey).get();
    const dataArmazenada = doc.exists ? doc.data()?.dataNascimento : null;

    if (dataArmazenada && dataArmazenada !== dataFormatada) {
      showMsg('Data de nascimento não confere. Tente novamente.');
      if (btn) { btn.disabled = false; btn.textContent = 'Redefinir senha'; }
      return;
    }

    if (!dataArmazenada) {
      showMsg('Conta sem data de nascimento cadastrada. Você pode redefinir a senha, mas recomendamos atualizar seu cadastro depois.');
    }

    await auth.confirmPasswordReset(oobCode, senha);
    renderSucesso();
  } catch (error) {
    if (btn) { btn.disabled = false; btn.textContent = 'Redefinir senha'; }
    const msgs = {
      'auth/expired-action-code': 'O link expirou. Solicite uma nova redefinição de senha.',
      'auth/invalid-action-code': 'Link inválido ou já utilizado. Solicite uma nova redefinição.',
      'auth/weak-password': 'Senha muito fraca. Use letras, números e no mínimo 8 caracteres.'
    };
    showMsg(msgs[error.code] || error.message || 'Erro ao redefinir. Tente novamente.');
  }
}

async function init() {
  const oobCode = getOobCode();

  if (!oobCode) {
    renderErro('Link inválido ou inexistente. Solicite uma nova redefinição de senha na página de login.');
    return;
  }

  try {
    const info = await auth.checkActionCode(oobCode);
    const email = info.data?.email || '';

    if (!email) {
      renderErro('Não foi possível identificar o e-mail. O link pode estar expirado ou inválido.');
      return;
    }

    renderForm(email);
    document.addEventListener('paste', onPasteProtegerSenha);
  } catch (error) {
    const msgs = {
      'auth/expired-action-code': 'O link expirou. Solicite uma nova redefinição de senha na página de login.',
      'auth/invalid-action-code': 'Link inválido ou já utilizado.'
    };
    renderErro(msgs[error.code] || 'Link inválido ou expirado. Solicite uma nova redefinição de senha.');
  }
}

document.addEventListener('DOMContentLoaded', init);
