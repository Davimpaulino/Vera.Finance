import { test, before } from 'node:test';
import assert from 'node:assert/strict';

const { usandoPostgres } = await import('./apoio/ambiente.js');
const { banco } = await import('../src/config/banco.js');
const { popularDadosDeTeste, CONTA_DE_TESTE } = await import('./apoio/dadosDeTeste.js');
const { PrecoModel } = await import('../src/models/PrecoModel.js');
const { MercadoModel } = await import('../src/models/MercadoModel.js');
const { ComparacaoModel } = await import('../src/models/ComparacaoModel.js');
const { UsuarioModel } = await import('../src/models/UsuarioModel.js');

// A dica de preço do painel e do sino lia a tabela precos inteira. No PostgreSQL ela passou a ler
// só o mercado de sempre e os preços recentes dos produtos dele nos mercados do raio
// (PrecoModel.paraDica). O resultado tem de ser o mesmo da conta com a tabela inteira.

/** A dica calculada como antes: com a tabela de preços inteira. */
async function dicaComATabelaInteira(mercados, habitualId) {
  const original = PrecoModel.paraDica;
  const todos = await banco.listar('precos');
  PrecoModel.paraDica = async () => todos;
  try {
    return await ComparacaoModel.dica(mercados, habitualId);
  } finally {
    PrecoModel.paraDica = original;
  }
}

before(async () => {
  await popularDadosDeTeste();
});

test('dados de teste: a dica é a mesma lendo só o que importa ou a tabela inteira', async () => {
  const perfil = await UsuarioModel.buscar(CONTA_DE_TESTE.uid);
  const mercados = await MercadoModel.dentroDoRaio(perfil.local.raioKm, perfil.local);
  assert.ok(mercados.length > 1);
  PrecoModel.limparCache();
  const esperada = await dicaComATabelaInteira(mercados, perfil.local.mercadoHabitual);
  assert.ok(esperada, 'os dados de teste têm uma dica');
  assert.deepEqual(await ComparacaoModel.dica(mercados, perfil.local.mercadoHabitual), esperada);
  if (usandoPostgres) {
    const lidos = await PrecoModel.paraDica(
      perfil.local.mercadoHabitual,
      mercados.map(mercado => mercado.id)
    );
    const todos = await banco.listar('precos');
    assert.ok(lidos.length < todos.length / 2, `${lidos.length} de ${todos.length} preços`);
  }
});

test('sem mercado de sempre ou sem mercado no raio, a dica não lê preço nenhum', async () => {
  const original = PrecoModel.paraDica;
  let leituras = 0;
  PrecoModel.paraDica = async (...argumentos) => {
    leituras++;
    return original.apply(PrecoModel, argumentos);
  };
  try {
    assert.equal(await ComparacaoModel.dica([{ id: 'nagumo', nome: 'Nagumo' }], null), null);
    assert.equal(await ComparacaoModel.dica([], 'nagumo'), null);
  } finally {
    PrecoModel.paraDica = original;
  }
  assert.equal(leituras, 0);
});

test('base sorteada: a dica é a mesma lendo só o que importa ou a tabela inteira', async () => {
  let semente = 99;
  const sorteio = n => {
    semente = (semente * 16807) % 2147483647;
    return semente % n;
  };
  const DIA = 86400000;
  const mercados = Array.from({ length: 8 }, (_, i) => ({
    id: `sorteado-${i}`,
    nome: `Mercado ${i}`,
    distanciaKm: i
  }));
  const caminhos = {};
  for (let i = 0; i < 1500; i++) {
    const produto = `Produto ${sorteio(60)}`;
    // Mercados fora do raio e de site também entram na base, como na vida real.
    const mercadoId = sorteio(10) < 8 ? `sorteado-${sorteio(8)}` : `rede-x${sorteio(3)}`;
    caminhos[`precos/s${String(sorteio(1e9)).padStart(9, '0')}-${i}`] = {
      produto,
      mercadoId,
      preco: 5 + sorteio(400) / 10,
      data: new Date(Date.now() - (sorteio(120) - 3) * DIA - sorteio(DIA)).toISOString(),
      origem: sorteio(2) ? 'nfce' : 'site'
    };
  }
  await banco.atualizarVarios(caminhos);
  let comDica = 0;
  for (const habitual of mercados) {
    for (const raio of [mercados, mercados.slice(0, 4), mercados.filter((_, i) => i % 3 === 0)]) {
      PrecoModel.limparCache();
      const esperada = await dicaComATabelaInteira(raio, habitual.id);
      if (esperada) comDica++;
      assert.deepEqual(await ComparacaoModel.dica(raio, habitual.id), esperada, habitual.id);
    }
  }
  assert.ok(comDica > 5, `${comDica} casos com dica`);
});
