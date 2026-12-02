// Contas feitas no navegador enquanto a gravação vai para a API (UI otimista). Cada função recebe
// o dado de uma tela (a resposta de um GET) e devolve o dado novo, sem mexer no original. São
// aproximações: a resposta da API chega logo depois e manda no que fica na tela.

const round2 = valor => Math.round(valor * 100) / 100;

/** Categoria com mais `valor` gasto: uso, livre, porcentagem e estouro. */
function comUso(categoria, valor) {
  const usado = round2(categoria.usado + valor);
  const limite = Number(categoria.limite) || 0;
  return {
    ...categoria,
    usado,
    livre: round2(limite - usado),
    pct: limite ? Math.round((usado / limite) * 100) : 0,
    status: limite && usado > limite ? 'estourou' : categoria.status,
    lancamentos: (categoria.lancamentos || 0) + 1
  };
}

/** Painel (GET /dashboard) com um lançamento novo: últimos, saldo, categoria e projeção. */
export function comGastoNoPainel(painel, lancamento) {
  const ultimos = [lancamento, ...painel.ultimos].slice(0, 6);
  if (lancamento.tipo !== 'saida') return { ...painel, ultimos };
  const valor = lancamento.valor;
  const dias = (painel.ciclo?.restantes ?? 0) + 1;
  return {
    ...painel,
    ultimos,
    livre: round2(painel.livre - valor),
    porDia: round2(Math.max(0, painel.porDia - valor / dias)),
    fechaEm: round2(painel.fechaEm - valor),
    projecao: painel.projecao.map((ponto, i) => (i >= painel.hojeIndex ? round2(ponto - valor) : ponto)),
    categorias: painel.categorias.map(c => (c.id === lancamento.categoriaId ? comUso(c, valor) : c)),
    stats: {
      ...painel.stats,
      gastoCiclo: round2(painel.stats.gastoCiclo + valor),
      difAnterior: round2(painel.stats.difAnterior + valor)
    }
  };
}

/** Lançamentos do ciclo (GET /lancamentos) sem um lançamento: dias, totais do dia e números. */
export function semLancamento(pagina, lancamento) {
  const dias = pagina.dias
    .map(dia => {
      const itens = dia.itens.filter(item => item.id !== lancamento.id);
      if (itens.length === dia.itens.length) return dia;
      const soma = tipo => round2(itens.filter(i => i.tipo === tipo).reduce((t, i) => t + i.valor, 0));
      return { ...dia, itens, saidas: soma('saida'), entradas: soma('entrada') };
    })
    .filter(dia => dia.itens.length);
  const { stats } = pagina;
  const saida = lancamento.tipo === 'saida';
  const saidasCount = stats.saidasCount - (saida ? 1 : 0);
  const deNota = stats.deNota - (saida && lancamento.origem === 'nota' ? 1 : 0);
  const descricoes = [...stats.entradasDescricao];
  if (!saida) {
    const posicao = descricoes.indexOf(lancamento.titulo);
    if (posicao >= 0) descricoes.splice(posicao, 1);
  }
  return {
    ...pagina,
    dias,
    stats: {
      ...stats,
      saidas: saida ? round2(stats.saidas - lancamento.valor) : stats.saidas,
      saidasCount,
      entradas: saida ? stats.entradas : round2(stats.entradas - lancamento.valor),
      entradasDescricao: descricoes,
      deNota,
      deNotaPct: saidasCount ? Math.round((deNota / saidasCount) * 100) : 0
    }
  };
}

/** Números do topo de Metas & limites a partir das metas e dos limites da tela. */
function comNumerosDasMetas(pagina) {
  return {
    ...pagina,
    stats: {
      ...pagina.stats,
      guardado: round2(pagina.metas.reduce((t, m) => t + m.guardado, 0)),
      aporteCiclo: round2(pagina.metas.reduce((t, m) => t + m.aporteCiclo, 0)),
      ativas: pagina.metas.length,
      estouradas: pagina.limites
        .filter(c => c.status === 'estourou')
        .map(c => ({ nome: c.nome, acima: round2(c.usado - c.limite) }))
    }
  };
}

/** Metas & limites (GET /metas) com dinheiro guardado (ou retirado, valor negativo) numa meta. */
export function comAporte(pagina, metaId, valor) {
  const metas = pagina.metas.map(meta => {
    if (meta.id !== metaId) return meta;
    const guardado = round2(meta.guardado + valor);
    return {
      ...meta,
      guardado,
      falta: round2(Math.max(0, meta.alvo - guardado)),
      pct: meta.alvo ? Math.min(100, Math.round((guardado / meta.alvo) * 100)) : 0,
      aporteCiclo: round2(meta.aporteCiclo + valor)
    };
  });
  return comNumerosDasMetas({ ...pagina, metas });
}

/** Metas & limites com a meta como a API devolveu. */
export function comMeta(pagina, meta) {
  return comNumerosDasMetas({
    ...pagina,
    metas: pagina.metas.map(atual => (atual.id === meta.id ? meta : atual))
  });
}

/** Metas & limites com o limite (ou o aviso de 80%) de uma categoria trocado. */
export function comLimite(pagina, categoriaId, campos) {
  const limites = pagina.limites.map(categoria => {
    if (categoria.id !== categoriaId) return categoria;
    const nova = { ...categoria, ...campos };
    if (campos.limite === undefined) return nova;
    const limite = Number(campos.limite) || 0;
    const estourou = limite > 0 && nova.usado > limite;
    return {
      ...nova,
      livre: round2(limite - nova.usado),
      pct: limite ? Math.round((nova.usado / limite) * 100) : 0,
      status: estourou ? 'estourou' : categoria.status === 'estourou' ? 'ok' : categoria.status
    };
  });
  return comNumerosDasMetas({ ...pagina, limites });
}

/** Metas & limites com o estado da categoria que a API devolveu (PATCH /categorias/:id). */
export function comEstadoDaCategoria(pagina, estado) {
  if (!estado) return pagina;
  return comNumerosDasMetas({
    ...pagina,
    limites: pagina.limites.map(categoria => (categoria.id === estado.id ? estado : categoria))
  });
}

/** Lista de compras (GET /lista) com campos trocados num item (quantidade, comprado). */
export function comItemDaLista(lista, itemId, campos) {
  return { ...lista, itens: lista.itens.map(item => (item.id === itemId ? { ...item, ...campos } : item)) };
}

/** Lista de compras sem um item. */
export function semItemDaLista(lista, itemId) {
  return { ...lista, itens: lista.itens.filter(item => item.id !== itemId) };
}
