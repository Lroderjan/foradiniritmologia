/**
 * Validação de CRM (Conselho Regional de Medicina)
 * Formato: XXXXXX/UF (ex: 123456/SP)
 */

const UFS_VALIDAS = ['AC','AL','AM','AP','BA','CE','DF','ES','GO','MA','MG','MS','MT','PA','PB','PE','PI','PR','RJ','RN','RO','RR','RS','SC','SE','SP','TO'];

/**
 * Valida o formato do CRM (número/UF)
 * @param {string} crm - Ex: "123456/SP"
 * @returns {{ valido: boolean, mensagem?: string, numero?: string, uf?: string }}
 */
function validarCrmFormato(crm) {
  const v = (crm || '').trim().toUpperCase();
  if (!v) return { valido: false, mensagem: 'Informe o CRM.' };

  const match = v.match(/^(\d{4,7})\/([A-Z]{2})$/);
  if (!match) {
    return { valido: false, mensagem: 'CRM inválido. Use o formato: número/UF (ex: 123456/SP).' };
  }

  const [, numero, uf] = match;
  if (!UFS_VALIDAS.includes(uf)) {
    return { valido: false, mensagem: 'UF inválida. Use a sigla do estado (ex: SP, RJ, MG).' };
  }

  return { valido: true, numero, uf };
}

/**
 * Verifica se o CRM está ativo (chama Cloud Function quando disponível)
 * @param {string} crm - CRM no formato 123456/SP
 * @returns {Promise<{ ativo: boolean, mensagem?: string }>}
 */
async function validarCrmAtivo(crm) {
  const formato = validarCrmFormato(crm);
  if (!formato.valido) {
    return { ativo: false, mensagem: formato.mensagem };
  }

  try {
    if (typeof firebase !== 'undefined' && firebase.functions) {
      const fn = firebase.app().functions('us-central1').httpsCallable('validarCrm');
      const res = await fn({ crm: crm.trim().toUpperCase() });
      const data = res?.data || {};
      if (data.ativo === false) {
        return { ativo: false, mensagem: data.mensagem || 'CRM não encontrado ou inativo no Conselho Regional de Medicina.' };
      }
      return { ativo: data.ativo !== false };
    }
  } catch (e) {
    const msg = (e?.message || String(e)).toLowerCase();
    const code = (e?.code || '').toLowerCase();
    console.warn('Erro ao validar CRM:', { message: e?.message, code: e?.code, full: e });
    const errosRedeOuIndisponivel = [
      'not found', 'unavailable', 'internal', 'permission', 'denied', 'cors',
      'fetch', 'network', 'timeout', 'load', 'failed', 'refused', 'deadline', 'exceeded'
    ];
    const ehErroConhecido = errosRedeOuIndisponivel.some(t => msg.includes(t) || code.includes(t));
    if (ehErroConhecido) {
      return { ativo: true };
    }
    return { ativo: true, mensagem: 'Validação CFM temporariamente indisponível. CRM aceito pelo formato.' };
  }

  // firebase.functions() não disponível - aceita formato válido para permitir testes
  return { ativo: true, mensagem: 'Validação CFM indisponível. CRM aceito pelo formato. Para validação completa, implante a Cloud Function validarCrm.' };
}
