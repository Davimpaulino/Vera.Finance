import { banco } from '../config/banco.js';
import { cycleFor, addDays, startOfDay } from '../utils/dates.js';
import { FixoModel } from './FixoModel.js';
import { LancamentoModel } from './LancamentoModel.js';
import { CategoriaModel } from './CategoriaModel.js';

const ymd = d => new Date(d).toISOString().slice(0, 10).replace(/-/g, '');

/**
 * Garante que a renda fixa e os gastos fixos do ciclo atual existam como lançamentos
 * assim que o dia deles chega. Ids determinísticos evitam duplicar.
 *
 * Lê fixos, categorias e lançamentos de uma vez (o resumo do ciclo usa os mesmos, pelo cache do
 * pedido) e grava só os que faltam, todos numa gravação. Antes era uma leitura por fixo, uma
 * depois da outra, e uma gravação por lançamento que faltava.
 */
export async function materializarRecorrentes(owner, ownerUid) {
  const [fixos, cats, lancamentos] = await Promise.all([
    FixoModel.listar(ownerUid),
    CategoriaModel.listar(ownerUid),
    LancamentoModel.listar(ownerUid)
  ]);
  const novos = recorrentesQueFaltam(owner, ownerUid, { fixos, cats, lancamentos });
  if (Object.keys(novos).length) await banco.atualizarVarios(novos);
}

/**
 * Os lançamentos recorrentes do ciclo atual que ainda não existem, como { caminho: lançamento },
 * prontos para um atualizarVarios. Não lê nem grava nada: o cadastro guiado junta estes caminhos
 * com o resto do que grava.
 */
export function recorrentesQueFaltam(owner, ownerUid, { fixos, cats, lancamentos }) {
  const diaVirada = owner.ciclo?.diaVirada || 5;
  const ciclo = cycleFor(diaVirada);
  const hoje = startOfDay(new Date());
  const inicio = startOfDay(ciclo.inicio);
  const existentes = new Set(lancamentos.map(lancamento => lancamento.id));
  const criadoEm = new Date().toISOString();
  const novos = {};
  const seNovo = (id, dados) => {
    if (!existentes.has(id)) novos[LancamentoModel.caminho(ownerUid, id)] = { ...dados, criadoEm };
  };

  if (owner.ciclo?.rendaFixa > 0) {
    seNovo(`renda_${ymd(inicio)}`, {
      titulo: 'Salário',
      valor: owner.ciclo.rendaFixa,
      tipo: 'entrada',
      categoriaId: null,
      categoriaNome: 'entrada',
      origem: 'recorrente',
      data: inicio.toISOString(),
      quemId: ownerUid,
      quemNome: owner.nome || 'Você'
    });
  }

  for (const f of fixos) {
    // Data do fixo dentro do ciclo: o dia `f.dia` que cai entre o início e o fim.
    let data = new Date(inicio.getFullYear(), inicio.getMonth(), f.dia);
    if (data < inicio) data = new Date(inicio.getFullYear(), inicio.getMonth() + 1, f.dia);
    if (data > hoje || data > addDays(ciclo.fim, 0)) continue;
    const cat = cats.find(c => c.id === f.categoriaId) || cats.find(c => c.nome === f.categoria);
    seNovo(`fixo_${f.id}_${ymd(data)}`, {
      titulo: f.nome,
      valor: f.valor,
      tipo: 'saida',
      categoriaId: cat ? cat.id : null,
      categoriaNome: cat ? cat.nome : f.categoria,
      origem: 'recorrente',
      data: data.toISOString(),
      quemId: ownerUid,
      quemNome: owner.nome || 'Você'
    });
  }

  return novos;
}
