import { describe, expect, it } from 'vitest';
import {
  comAporte,
  comEstadoDaCategoria,
  comGastoNoPainel,
  comItemDaLista,
  comLimite,
  comMeta,
  semItemDaLista,
  semLancamento
} from '../src/lib/otimista.js';

const painel = {
  ciclo: { restantes: 9 },
  livre: 1000,
  porDia: 100,
  fechaEm: 500,
  projecao: [1200, 1100, 1000, 900, 800],
  hojeIndex: 2,
  categorias: [
    { id: 'comida', nome: 'Comida', limite: 500, usado: 450, livre: 50, pct: 90, status: 'vai-apertar', lancamentos: 3 },
    { id: 'casa', nome: 'Casa', limite: 1000, usado: 100, livre: 900, pct: 10, status: 'ok', lancamentos: 1 }
  ],
  ultimos: [{ id: 'l1' }, { id: 'l2' }, { id: 'l3' }, { id: 'l4' }, { id: 'l5' }, { id: 'l6' }],
  stats: { gastoCiclo: 550, difAnterior: 20, guardado: 0 }
};

describe('contas otimistas (lib/otimista.js)', () => {
  it('novo gasto no painel: saldo, categoria, últimos e projeção, sem mexer no original', () => {
    const original = structuredClone(painel);
    const novo = comGastoNoPainel(painel, { id: 'novo', tipo: 'saida', valor: 100, categoriaId: 'comida' });
    expect(painel).toEqual(original);
    expect(novo.livre).toBe(900);
    expect(novo.porDia).toBe(90);
    expect(novo.fechaEm).toBe(400);
    expect(novo.projecao).toEqual([1200, 1100, 900, 800, 700]);
    expect(novo.ultimos.map(l => l.id)).toEqual(['novo', 'l1', 'l2', 'l3', 'l4', 'l5']);
    expect(novo.categorias[0]).toMatchObject({ usado: 550, livre: -50, pct: 110, status: 'estourou', lancamentos: 4 });
    expect(novo.categorias[1]).toBe(painel.categorias[1]);
    expect(novo.stats).toMatchObject({ gastoCiclo: 650, difAnterior: 120 });
  });

  it('entrada no painel só entra nos últimos (o saldo vem da API)', () => {
    const novo = comGastoNoPainel(painel, { id: 'salario', tipo: 'entrada', valor: 3000 });
    expect(novo.livre).toBe(1000);
    expect(novo.ultimos[0].id).toBe('salario');
  });

  it('apagar lançamento: sai do dia (o dia vazio some) e dos números do ciclo', () => {
    const pagina = {
      dias: [
        { dia: '2026-12-02', itens: [{ id: 'a', tipo: 'saida', valor: 10, origem: 'nota' }], saidas: 10, entradas: 0 },
        {
          dia: '2026-12-01',
          itens: [
            { id: 'b', tipo: 'saida', valor: 5, origem: 'manual' },
            { id: 'c', tipo: 'entrada', valor: 3000, titulo: 'Salário' }
          ],
          saidas: 5,
          entradas: 3000
        }
      ],
      stats: { saidas: 15, saidasCount: 2, entradas: 3000, entradasDescricao: ['Salário'], deNota: 1, deNotaPct: 50 }
    };
    const semA = semLancamento(pagina, pagina.dias[0].itens[0]);
    expect(semA.dias.map(d => d.dia)).toEqual(['2026-12-01']);
    expect(semA.stats).toMatchObject({ saidas: 5, saidasCount: 1, deNota: 0, deNotaPct: 0 });
    const semC = semLancamento(pagina, pagina.dias[1].itens[1]);
    expect(semC.dias[1]).toMatchObject({ saidas: 5, entradas: 0 });
    expect(semC.stats).toMatchObject({ entradas: 0, entradasDescricao: [], saidas: 15 });
  });

  const metas = {
    metas: [
      { id: 'm1', nome: 'Reserva', alvo: 1000, guardado: 400, falta: 600, pct: 40, aporteCiclo: 0 },
      { id: 'm2', nome: 'Viagem', alvo: 500, guardado: 100, falta: 400, pct: 20, aporteCiclo: 50 }
    ],
    limites: [
      { id: 'comida', nome: 'Comida', limite: 500, usado: 450, livre: 50, pct: 90, status: 'vai-apertar', alerta80: true },
      { id: 'role', nome: 'Rolê', limite: 100, usado: 150, livre: -50, pct: 150, status: 'estourou', alerta80: true }
    ],
    stats: { guardado: 500, aporteCiclo: 50, ativas: 2, estouradas: [{ nome: 'Rolê', acima: 50 }] }
  };

  it('guardar na meta: guardado, falta, porcentagem e números do topo', () => {
    const nova = comAporte(metas, 'm1', 650);
    expect(nova.metas[0]).toMatchObject({ guardado: 1050, falta: 0, pct: 100, aporteCiclo: 650 });
    expect(nova.stats).toMatchObject({ guardado: 1150, aporteCiclo: 700 });
    const daApi = { ...metas.metas[1], guardado: 90, aporteCiclo: 40 };
    expect(comMeta(metas, daApi).stats).toMatchObject({ guardado: 490, aporteCiclo: 40 });
  });

  it('mudar limite: livre, porcentagem, estouro e a lista de estouradas', () => {
    const maior = comLimite(metas, 'role', { limite: 200 });
    expect(maior.limites[1]).toMatchObject({ limite: 200, livre: 50, pct: 75, status: 'ok' });
    expect(maior.stats.estouradas).toEqual([]);
    const menor = comLimite(metas, 'comida', { limite: 400 });
    expect(menor.limites[0]).toMatchObject({ status: 'estourou', livre: -50 });
    expect(menor.stats.estouradas.map(e => e.nome)).toEqual(['Comida', 'Rolê']);
    expect(comLimite(metas, 'comida', { alerta80: false }).limites[0].alerta80).toBe(false);
    const estado = { ...metas.limites[0], limite: 600, status: 'ok' };
    expect(comEstadoDaCategoria(metas, estado).limites[0]).toBe(estado);
    expect(comEstadoDaCategoria(metas, null)).toBe(metas);
  });

  it('lista de compras: muda um item ou tira', () => {
    const lista = { itens: [{ id: 'a', qtd: 1, done: false }, { id: 'b', qtd: 2, done: false }], totais: [] };
    expect(comItemDaLista(lista, 'a', { qtd: 3 }).itens[0]).toEqual({ id: 'a', qtd: 3, done: false });
    expect(semItemDaLista(lista, 'a').itens.map(i => i.id)).toEqual(['b']);
  });
});
