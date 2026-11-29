import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daCaixa } from './apoio/caixa.js';

await import('./apoio/ambiente.js');

// Redes regionais (`ufs` no RedeModel): "Pague Menos" em Fortaleza é a rede de farmácias, e não o
// supermercado do interior de SP; "Amigão" em Recife é homônimo. ViaCEP, Nominatim e o mapa
// (Overpass) respondem de mentira.
const FORTALEZA = { lat: -3.7319, lng: -38.5267 };
const CAMPINAS = { lat: -22.9056, lng: -47.0608 };
const perto = (ponto, centro) => Math.abs(ponto.lat - centro.lat) < 0.02;
const mercadosEm = centro => ({
  elements: [
    { type: 'node', id: 1, lat: centro.lat + 0.001, lon: centro.lng, tags: { shop: 'supermarket', name: 'Pague Menos' } },
    { type: 'node', id: 2, lat: centro.lat + 0.002, lon: centro.lng, tags: { shop: 'supermarket', name: 'Amigão' } },
    { type: 'node', id: 3, lat: centro.lat + 0.003, lon: centro.lng, tags: { shop: 'wholesale', name: 'Atacadão' } },
    // Drogaria marcada como mercado no mapa: fica de fora.
    {
      type: 'node',
      id: 4,
      lat: centro.lat + 0.004,
      lon: centro.lng,
      tags: { shop: 'supermarket', amenity: 'pharmacy', name: 'Pague Menos' }
    },
    { type: 'node', id: 5, lat: centro.lat + 0.005, lon: centro.lng, tags: { shop: 'supermarket', name: 'Farmácia Pague Menos' } }
  ]
});
const CEPS = {
  60110000: { logradouro: 'Avenida Santos Dumont', bairro: 'Aldeota', localidade: 'Fortaleza', uf: 'CE' },
  13010000: { logradouro: 'Rua Barão de Jaguara', bairro: 'Centro', localidade: 'Campinas', uf: 'SP' }
};

const consultasAoMapa = [];
globalThis.fetch = async (endereco, opcoes = {}) => {
  const url = new URL(String(endereco));
  const json = corpo => ({ ok: true, status: 200, json: async () => corpo });
  if (url.hostname === 'viacep.com.br') return json(CEPS[url.pathname.split('/')[2]] || { erro: true });
  if (url.hostname === 'nominatim.openstreetmap.org') {
    const q = url.searchParams.get('q');
    if (q.includes('Fortaleza')) return json([{ lat: String(FORTALEZA.lat), lon: String(FORTALEZA.lng) }]);
    if (q.includes('Campinas')) return json([{ lat: String(CAMPINAS.lat), lon: String(CAMPINAS.lng) }]);
    return json([]);
  }
  if (url.pathname.endsWith('/interpreter')) {
    const centro = daCaixa(decodeURIComponent(String(opcoes.body)));
    consultasAoMapa.push(centro);
    if (perto(centro, FORTALEZA)) return json(mercadosEm(FORTALEZA));
    if (perto(centro, CAMPINAS)) return json(mercadosEm(CAMPINAS));
    return json(mercadosEm(centro));
  }
  throw new Error(`fetch inesperado: ${url}`);
};

const { RedeModel, REDES } = await import('../src/models/RedeModel.js');
const { RegiaoModel } = await import('../src/models/RegiaoModel.js');
const { CoberturaModel } = await import('../src/models/CoberturaModel.js');
const { ufDe, ufDoCep, ufNoFim, ufDasTags } = await import('../src/utils/uf.js');

test('UF pela sigla, pelo nome, pelo CEP e pelo fim de "Cidade - UF"', () => {
  assert.equal(ufDe('sp'), 'SP');
  assert.equal(ufDe('Ceará'), 'CE');
  assert.equal(ufDe('Sao Paulo'), 'SP');
  assert.equal(ufDe('XX'), null);
  assert.equal(ufDe(''), null);
  assert.equal(ufDoCep('60110-000'), 'CE');
  assert.equal(ufDoCep('13334100'), 'SP');
  assert.equal(ufDoCep('79600-000'), 'MS');
  assert.equal(ufDoCep('70000000'), 'DF');
  assert.equal(ufDoCep('7400000'), null);
  assert.equal(ufNoFim('Campinas - SP'), 'SP');
  assert.equal(ufNoFim('Rua A, 10, Centro, FORTALEZA, CE'), 'CE');
  assert.equal(ufNoFim('São Paulo'), null, 'cidade sem UF não vira UF');
  assert.equal(ufNoFim(''), null);
  assert.equal(ufDasTags({ 'addr:state': 'Ceará' }), 'CE');
  assert.equal(ufDasTags({ 'addr:postcode': '13010-000' }), 'SP');
  assert.equal(ufDasTags({}), null);
});

test('toda rede com `ufs` lista só siglas de estado, sem repetir', () => {
  for (const rede of REDES.filter(rede => rede.ufs)) {
    assert.ok(rede.ufs.length > 0, rede.id);
    assert.equal(new Set(rede.ufs).size, rede.ufs.length, rede.id);
    for (const uf of rede.ufs) assert.equal(ufDe(uf), uf, `${rede.id}: ${uf}`);
  }
  assert.deepEqual(RedeModel.buscar('paguemenos').ufs, ['SP']);
  assert.deepEqual(RedeModel.buscar('amigao').ufs, ['SP', 'MS']);
  assert.equal(RedeModel.buscar('atacadao').ufs, undefined, 'rede nacional não tem ufs');
});

test('Pague Menos em Fortaleza (CE) não é reconhecida; em Campinas (SP) é', () => {
  assert.equal(RedeModel.identificar('Pague Menos', { uf: 'CE' }), null);
  assert.equal(RedeModel.identificar('Pague Menos', { uf: 'SP' }).id, 'paguemenos');
  // Sem UF conhecida, como antes.
  assert.equal(RedeModel.identificar('Pague Menos').id, 'paguemenos');
  assert.equal(RedeModel.identificar('Pague Menos', { uf: null }).id, 'paguemenos');
  assert.equal(RedeModel.identificar('Amigão', { uf: 'PE' }), null);
  assert.equal(RedeModel.identificar('Amigão', { uf: 'MS' }).id, 'amigao');
  // Rede nacional vale em qualquer estado.
  assert.equal(RedeModel.identificar('Atacadão', { uf: 'CE' }).id, 'atacadao');
  assert.equal(RedeModel.identificar('Loja 1', 'Pague Menos', { uf: 'ce' }), null);
});

test('no mapa: a UF da região vem da cidade ("Fortaleza - CE"), e farmácia fica de fora', async () => {
  const fortaleza = await RegiaoModel.mercadosPerto({ ...FORTALEZA, cidade: 'Fortaleza - CE' }, 5, { guardar: false });
  assert.deepEqual(
    fortaleza.map(mercado => [mercado.nome, mercado.redeId]),
    [
      ['Pague Menos', null],
      ['Amigão', null],
      ['Atacadão', 'atacadao']
    ]
  );
  const campinas = await RegiaoModel.mercadosPerto({ ...CAMPINAS, cidade: 'Campinas - SP' }, 5, { guardar: false });
  assert.deepEqual(
    campinas.map(mercado => mercado.redeId),
    ['paguemenos', 'amigao', 'atacadao']
  );
  // `uf` explícita (o script das cidades) vale mais que a cidade.
  const comUf = await RegiaoModel.mercadosPerto(FORTALEZA, 5, { guardar: false, uf: 'CE' });
  assert.equal(comUf[0].redeId, null);
  // Sem UF conhecida, o comportamento de antes.
  const semUf = await RegiaoModel.mercadosPerto(FORTALEZA, 5, { guardar: false });
  assert.equal(semUf[0].redeId, 'paguemenos');
});

test('a UF do próprio mercado no mapa (addr:state ou CEP) vale mais que a da região', async () => {
  const centro = { lat: -20.7, lng: -51.7, cidade: 'Castilho - SP' };
  const antes = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      elements: [
        { type: 'node', id: 11, lat: -20.701, lon: -51.7, tags: { shop: 'supermarket', name: 'Pague Menos', 'addr:state': 'MS' } },
        { type: 'node', id: 12, lat: -20.702, lon: -51.7, tags: { shop: 'supermarket', name: 'Amigão', 'addr:postcode': '79600-000' } }
      ]
    })
  });
  try {
    const mercados = await RegiaoModel.mercadosPerto(centro, 5, { guardar: false });
    assert.deepEqual(
      mercados.map(mercado => [mercado.nome, mercado.uf, mercado.redeId]),
      [
        ['Pague Menos', 'MS', null],
        ['Amigão', 'MS', 'amigao']
      ]
    );
  } finally {
    globalThis.fetch = antes;
  }
});

test('verificador de CEP: a UF vem do ViaCEP', async () => {
  CoberturaModel.limparCache();
  const deFortaleza = await CoberturaModel.doCep('60110000');
  assert.equal(deFortaleza.situacao, 'ok');
  assert.deepEqual(
    deFortaleza.redes.filter(grupo => grupo.precoOnline).map(grupo => grupo.id),
    ['atacadao']
  );
  // Em Fortaleza, "Pague Menos" e "Amigão" aparecem como mercados sem preço online.
  assert.ok(deFortaleza.redes.some(grupo => !grupo.precoOnline && grupo.nome === 'Pague Menos'));
  const deCampinas = await CoberturaModel.doCep('13010000');
  assert.deepEqual(
    deCampinas.redes.filter(grupo => grupo.precoOnline).map(grupo => grupo.id),
    ['paguemenos', 'amigao', 'atacadao']
  );
});
