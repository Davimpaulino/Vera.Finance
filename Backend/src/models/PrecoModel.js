import { banco } from '../config/banco.js';
import { matchScore, normalize } from '../utils/text.js';
import { resumoDaChaveDaNota } from '../utils/resumoDaNota.js';
import { guardarComTeto } from '../utils/cache.js';

const VALIDADE_DO_CACHE_MS = 60000;
let precosEmCache = null;
let lidoEm = 0;

// A dica só usa preço fresco (até 14 dias) fora do mercado de sempre; 16 dias dão folga para o
// fuso e para o arredondamento do dia, e a conta exata fica com a ComparacaoModel.
const DIAS_DOS_PRECOS_DA_DICA = 16;
// Preços da dica por mercado de sempre e mercados do raio. O painel e o sino pedem juntos: a
// segunda chamada usa a mesma consulta (a promessa fica guardada).
const dicasEmCache = new Map();
const TETO_DAS_DICAS = 1000;

export const PrecoModel = {
  async listar() {
    if (precosEmCache && Date.now() - lidoEm < VALIDADE_DO_CACHE_MS) return precosEmCache;
    precosEmCache = await banco.listar('precos');
    lidoEm = Date.now();
    return precosEmCache;
  },

  limparCache() {
    precosEmCache = null;
    dicasEmCache.clear();
  },

  /**
   * Os preços que a dica do painel e do sino precisa (ComparacaoModel.dica). No PostgreSQL, uma
   * consulta pelo índice: o mercado de sempre e os preços recentes dos produtos dele nos mercados
   * do raio, nunca a tabela inteira (que cresce com cada busca nos sites das redes). Nos outros
   * bancos, a tabela inteira, como antes.
   */
  async paraDica(mercadoId, mercadoIds) {
    if (typeof banco.precosDaDica !== 'function') return this.listar();
    const ids = [...new Set(mercadoIds)].sort();
    const chave = JSON.stringify([mercadoId, ids]);
    const guardado = dicasEmCache.get(chave);
    if (guardado && Date.now() - guardado.em < VALIDADE_DO_CACHE_MS) return guardado.promessa;
    const desde = new Date(Date.now() - DIAS_DOS_PRECOS_DA_DICA * 86400000)
      .toISOString()
      .slice(0, 10);
    const promessa = banco.precosDaDica({ mercadoId, mercadoIds: ids, desde });
    guardarComTeto(dicasEmCache, chave, { em: Date.now(), promessa }, TETO_DAS_DICAS);
    promessa.catch(() => {
      if (dicasEmCache.get(chave)?.promessa === promessa) dicasEmCache.delete(chave);
    });
    return promessa;
  },

  async adicionar(dados) {
    const id = await banco.adicionar('precos', { ...dados, produtoKey: normalize(dados.produto) });
    this.limparCache();
    return id;
  },

  /**
   * Grava os preços de uma nota lida na base anônima. O id usa um resumo (hash) da chave da nota:
   * evita contar a mesma nota duas vezes sem guardar a chave de acesso, que abre a nota completa
   * no portal da Fazenda (e lá pode aparecer o CPF de quem comprou).
   */
  async gravarDaNota(nota, mercadoId) {
    const data = nota.compradoEm || new Date().toISOString();
    const resumo = resumoDaChaveDaNota(nota.chave);
    const caminhos = {};
    nota.itens.forEach((item, i) => {
      caminhos[`precos/n${resumo}-${i + 1}`] = {
        produto: item.produto,
        produtoKey: normalize(item.produto),
        categoria: item.categoria,
        codigo: item.codigo || '',
        mercadoId,
        preco: item.preco,
        data,
        origem: 'nfce'
      };
    });
    await banco.atualizarVarios(caminhos);
    this.limparCache();
  },

  async buscarProdutos(busca) {
    const precos = await this.listar();
    const porProduto = new Map();
    precos.forEach(preco => {
      const atual = porProduto.get(preco.produto) || {
        produto: preco.produto,
        categoria: preco.categoria,
        leituras: 0
      };
      atual.leituras += 1;
      porProduto.set(preco.produto, atual);
    });
    return [...porProduto.values()]
      .map(produto => ({ ...produto, score: matchScore(busca, produto.produto) }))
      .filter(produto => produto.score > 0)
      .sort((a, b) => b.score - a.score || b.leituras - a.leituras);
  },

  async doProduto(produto) {
    const precos = await this.listar();
    return precos.filter(preco => preco.produto === produto);
  }
};
