import { preCarregar } from './dados.js';

// As telas do app: o pedaço de JavaScript de cada uma e o GET que ela faz ao abrir. O App.jsx
// carrega as telas por aqui, e o menu pede tela e dados antes do clique (ao passar o mouse, focar
// ou tocar), para a troca de tela não esperar nem o arquivo nem a API.
export const TELAS = {
  '/app': { importar: () => import('../pages/app/Painel.jsx'), dados: '/dashboard' },
  '/app/lancamentos': {
    importar: () => import('../pages/app/Lancamentos.jsx'),
    // O mesmo endereço que a tela pede ao abrir sem filtro (busca, categoria e tipo vazios).
    dados: '/lancamentos?q=&categoria=&tipo='
  },
  '/app/relatorios': { importar: () => import('../pages/app/Relatorios.jsx'), dados: '/relatorios' },
  '/app/metas': { importar: () => import('../pages/app/Metas.jsx'), dados: '/metas' },
  '/app/categorias': { importar: () => import('../pages/app/Categorias.jsx'), dados: '/categorias' },
  '/app/comparar': { importar: () => import('../pages/app/Comparar.jsx') },
  // A lista compara os preços nos sites das redes a cada pedido: os dados só vêm ao abrir.
  '/app/lista': { importar: () => import('../pages/app/Lista.jsx') },
  '/app/familia': { importar: () => import('../pages/app/Familia.jsx'), dados: '/familia' },
  '/app/configuracoes': { importar: () => import('../pages/app/Configuracoes.jsx') }
};

/** A casca do app (menu, novo gasto, sino), num pedaço só dela. */
export const importarCasca = () => import('../components/app/AppShell.jsx');

// Telas que quem entra no app quase sempre abre: os dados vêm logo depois do painel.
export const TELAS_PRINCIPAIS = ['/app', '/app/lancamentos'];

/** Baixa o pedaço da tela e, se `comDados`, pede os dados dela (só se o guardado estiver velho). */
export function preCarregarTela(caminho, { comDados = true } = {}) {
  const tela = TELAS[caminho];
  if (!tela) return;
  tela.importar().catch(() => {});
  if (comDados && tela.dados) preCarregar(tela.dados);
}
