/**
 * Módulo de relatórios médicos - Firestore e exportação PDF
 * Depende de: firebase (app, auth, firestore)
 */

/**
 * Busca dados da coleção 'pacientes' do Firestore e gera uma tabela formatada
 * para impressão/PDF como relatório médico
 * @returns {Promise<{html: string, pacientes: Array}>} - HTML da tabela e dados
 */
async function gerarRelatorioPacientes() {
  const db = firebase.firestore();
  const snapshot = await db.collection('pacientes').get();

  const pacientes = [];
  snapshot.forEach(doc => {
    pacientes.push({ id: doc.id, ...doc.data() });
  });
  pacientes.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));

  const html = gerarTabelaRelatorioHTML(pacientes);
  return { html, pacientes };
}

/**
 * Gera HTML da tabela formatada para impressão médica
 * @param {Array} pacientes - Lista de documentos de pacientes
 * @returns {string} - HTML da tabela
 */
function gerarTabelaRelatorioHTML(pacientes) {
  const dataGeracao = new Date().toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const cabecalho = `
    <div class="relatorio-header">
      <h1>Relatório de Pacientes</h1>
      <p class="subtitulo">Foradini Ritmologia</p>
      <p class="data">Gerado em: ${escaparHtmlRelatorio(dataGeracao)}</p>
    </div>
  `;

  if (pacientes.length === 0) {
    return `
      ${cabecalho}
      <p class="relatorio-vazio">Nenhum paciente encontrado na base de dados.</p>
    `;
  }

  let colunas = identificarColunas(pacientes);
  if (colunas.length === 0) colunas = [{ campo: 'id', label: 'ID' }, { campo: 'nome', label: 'Nome' }];
  const thead = colunas.map(c => `<th>${escaparHtmlRelatorio(c.label)}</th>`).join('');
  const tbody = pacientes.map(p => {
    const cells = colunas.map(col => {
      const valor = obterValorCampo(p, col.campo);
      return `<td>${formatarValor(valor)}</td>`;
    });
    return `<tr>${cells.join('')}</tr>`;
  }).join('');

  const tabela = `
    <table class="relatorio-tabela">
      <thead><tr>${thead}</tr></thead>
      <tbody>${tbody}</tbody>
    </table>
  `;

  return cabecalho + tabela;
}

/**
 * Identifica colunas disponíveis nos documentos (campos comuns de paciente)
 */
function identificarColunas(pacientes) {
  const MAPEAMENTO = [
    { campo: 'nome', label: 'Nome' },
    { campo: 'cpf', label: 'CPF' },
    { campo: 'dataNascimento', label: 'Data Nasc.' },
    { campo: 'telefone', label: 'Telefone' },
    { campo: 'email', label: 'E-mail' },
    { campo: 'convenio', label: 'Convênio' },
    { campo: 'cartaoSus', label: 'Cartão SUS' },
    { campo: 'endereco', label: 'Endereço' },
    { campo: 'observacoes', label: 'Observações' }
  ];
  const camposPresentes = new Set();
  pacientes.forEach(p => {
    MAPEAMENTO.forEach(m => {
      if (p[m.campo] !== undefined && p[m.campo] !== null && p[m.campo] !== '') {
        camposPresentes.add(m.campo);
      }
    });
  });
  return MAPEAMENTO.filter(m => camposPresentes.has(m.campo));
}

function obterValorCampo(obj, campo) {
  const valor = obj[campo];
  if (valor && typeof valor.toDate === 'function') return valor.toDate();
  return valor;
}

function escaparHtmlRelatorio(s) {
  if (s == null || s === '') return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatarValor(valor) {
  if (valor == null || valor === '') return '—';
  if (valor instanceof Date) {
    return escaparHtmlRelatorio(valor.toLocaleDateString('pt-BR'));
  }
  return escaparHtmlRelatorio(String(valor));
}

/**
 * Abre janela de impressão com o relatório (permite salvar como PDF)
 * @param {string} html - HTML do relatório
 */
function imprimirRelatorio(html) {
  const janela = window.open('', '_blank');
  const cssHref = new URL('css/main.css', window.location.href).href;
  janela.document.write(`
    <!DOCTYPE html>
    <html lang="pt-BR" class="relatorio-print">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Relatório de Pacientes - Foradini Ritmologia</title>
      <link rel="stylesheet" href="${cssHref}">
    </head>
    <body>${html}<footer class="dev-credit">Desenvolvido por Luciana Roderjan</footer></body>
    </html>
  `);
  janela.document.close();
  janela.focus();
  const link = janela.document.querySelector('link[rel="stylesheet"]');
  const imprimirQuandoPronto = () => {
    janela.print();
    janela.close();
  };
  if (link) {
    link.addEventListener('load', imprimirQuandoPronto);
    link.addEventListener('error', () => setTimeout(imprimirQuandoPronto, 300));
  } else {
    setTimeout(imprimirQuandoPronto, 800);
  }
}
