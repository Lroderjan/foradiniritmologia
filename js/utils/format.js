/**
 * Utilitários de formatação e escape
 * Compartilhado por app, agenda e pacientes
 */

/**
 * Converte data dd/mm/aaaa para ISO (aaaa-mm-dd)
 * @returns {string|null} Data em formato ISO ou null se inválida
 */
function parseDataBr(dataStr) {
  if (!dataStr || !/^\d{2}\/\d{2}\/\d{4}$/.test(dataStr.trim())) return null;
  const [dd, mm, aaaa] = dataStr.split('/').map(Number);
  if (dd < 1 || dd > 31 || mm < 1 || mm > 12 || aaaa < 1900 || aaaa > 2100) return null;
  return `${aaaa}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/**
 * Converte data ISO (aaaa-mm-dd) para exibição dd/mm/aaaa
 */
function formatarDataBr(dataStr) {
  if (!dataStr || !/^\d{4}-\d{2}-\d{2}$/.test(dataStr)) return dataStr || '—';
  const [a, m, d] = dataStr.split('-');
  return `${d}/${m}/${a}`;
}

/**
 * Escape de atributos HTML para prevenir XSS
 */
function escaparAttr(s) {
  if (s == null || s === '') return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Escape de conteúdo HTML para prevenir XSS
 */
function escaparHtml(s) {
  if (s == null || s === '') return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
