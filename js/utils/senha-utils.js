/**
 * Utilitários de senha - validação, vazamento e hash
 * Usado em app.js e reset.js
 */

const REGEX_ESPECIAL = /[!@#$%^&*()_+\-=[\]{}|;:',.<>?/~`"\\]/;

/** Indica se o texto parece ser uma senha (evita colar em campos visíveis) */
function pareceConteudoDeSenha(texto) {
  if (!texto || typeof texto !== 'string') return false;
  const t = texto.trim();
  if (t.length < 8 || t.length > 128) return false;
  return /[A-Z]/.test(t) && /[a-z]/.test(t) && /[0-9]/.test(t) && REGEX_ESPECIAL.test(t);
}

function validarSenha(senha) {
  if (!senha || senha.length < 8) return 'A senha deve ter no mínimo 8 caracteres.';
  if (!/[A-Z]/.test(senha)) return 'A senha deve conter pelo menos uma letra maiúscula.';
  if (!/[a-z]/.test(senha)) return 'A senha deve conter pelo menos uma letra minúscula.';
  if (!/[0-9]/.test(senha)) return 'A senha deve conter pelo menos um número.';
  if (!REGEX_ESPECIAL.test(senha)) return 'A senha deve conter pelo menos um caractere especial (!@#$%^&* etc.).';
  return null;
}

async function hashSha1(text) {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-1', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/**
 * Verifica se a senha aparece em vazamentos de dados (Have I Been Pwned)
 * Usa k-anonimidade: envia apenas os 5 primeiros caracteres do hash
 * @returns {Promise<{comprometida: boolean, count?: number}>}
 */
async function senhaEmVazamento(senha) {
  try {
    const hash = await hashSha1(senha);
    const prefix = hash.substring(0, 5);
    const suffix = hash.substring(5);

    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { 'Add-Padding': 'true' }
    });

    if (!res.ok) return { comprometida: false };

    const text = await res.text();
    const linhas = text.split('\r\n');
    for (const linha of linhas) {
      const [h, countStr] = linha.split(':');
      if (h === suffix) {
        return { comprometida: true, count: parseInt(countStr || '0', 10) };
      }
    }
    return { comprometida: false };
  } catch (e) {
    console.warn('Verificação de vazamento indisponível:', e);
    return { comprometida: false };
  }
}
