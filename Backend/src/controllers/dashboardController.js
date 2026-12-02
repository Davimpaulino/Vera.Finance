import { contexto } from '../models/ContextoModel.js';
import { CicloModel } from '../models/CicloModel.js';
import { MetaModel } from '../models/MetaModel.js';
import { NotaModel } from '../models/NotaModel.js';
import { MercadoModel } from '../models/MercadoModel.js';
import { ComparacaoModel } from '../models/ComparacaoModel.js';
import { materializarRecorrentes } from '../models/RecorrenteModel.js';
import { NotificacaoModel } from '../models/NotificacaoModel.js';
import { apresentarMeta } from './metaController.js';
import { sum } from '../utils/money.js';

/**
 * O painel inteiro do contexto. Serve o GET /dashboard e a resposta das gravações que mudam o
 * ciclo (novo gasto, nota confirmada), para a tela se atualizar sem pedir o painel de novo.
 *
 * Depois do perfil (no contexto), tudo sai numa leva só de consultas em paralelo: recorrentes,
 * metas, notas, mercados e preços. Os dois resumos de ciclo reaproveitam os lançamentos, as
 * categorias e os fixos que os recorrentes já leram (cache do pedido).
 */
export async function montarPainel(ctx) {
  const local = ctx.owner.local || {};
  const [, metas, pendentes, mercados] = await Promise.all([
    materializarRecorrentes(ctx.owner, ctx.ownerUid),
    MetaModel.listar(ctx.ownerUid),
    NotaModel.pendentesVisiveis(ctx),
    MercadoModel.dentroDoRaio(local.raioKm || 5, local)
  ]);
  const [atual, anterior, dica] = await Promise.all([
    CicloModel.resumo(ctx, 0),
    CicloModel.resumo(ctx, -1),
    ComparacaoModel.dica(mercados, local.mercadoHabitual)
  ]);

  // Diferença com o ciclo anterior no mesmo ponto (mesmo número de dias).
  const anteriorAteHoje = sum(
    anterior.lancamentos.filter(
      l =>
        l.tipo === 'saida' &&
        new Date(l.data) - new Date(anterior.ciclo.inicio) < atual.ciclo.diaAtual * 86400000
    ),
    l => l.valor
  );
  const alerta =
    atual.categorias.find(c => c.status === 'vai-apertar') ||
    atual.categorias.find(c => c.status === 'estourou') ||
    null;
  const metasApresentadas = metas.map(m => apresentarMeta(m, atual.ciclo));
  const lancs = atual.lancamentos;

  return {
    ciclo: atual.ciclo,
    livre: atual.livre,
    porDia: atual.porDia,
    fechaEm: atual.fechaEm,
    projecao: atual.projecao,
    hojeIndex: atual.hojeIndex,
    categorias: atual.categorias,
    metas: metasApresentadas.slice(0, 2),
    ultimos: lancs.slice(0, 6),
    pendentes: pendentes.slice(0, 3),
    pendentesTotal: pendentes.length,
    alerta,
    dica,
    reservadoEm: atual.ciclo.inicio,
    stats: {
      gastoCiclo: atual.saidas,
      difAnterior: Math.round((atual.saidas - anteriorAteHoje) * 100) / 100,
      notasLidas: lancs.filter(l => l.origem === 'nota').length,
      economia: sum(lancs, l => l.economia || 0),
      comparacoes: lancs.filter(l => l.economia > 0).length,
      guardado: sum(metasApresentadas, m => m.guardado),
      aporteCiclo: sum(metasApresentadas, m => m.aporteCiclo)
    }
  };
}

/**
 * O painel e o contador do sino, para a resposta das gravações que mudam o ciclo: a tela troca o
 * painel e o número do sino na hora, sem pedir GET /dashboard e GET /notificacoes de novo.
 * Os recorrentes vêm primeiro para os dois verem os mesmos lançamentos.
 */
export async function painelEAvisos(ctx) {
  await materializarRecorrentes(ctx.owner, ctx.ownerUid);
  const [painel, avisos] = await Promise.all([montarPainel(ctx), NotificacaoModel.montar(ctx)]);
  return { painel, naoVistas: avisos.naoVistas };
}

export const dashboardController = {
  async get({ user }) {
    return montarPainel(await contexto(user.uid));
  }
};
