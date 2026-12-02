import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

await import('./apoio/ambiente.js');

// Pedido ao mapa de mercados (Overpass) no RegiaoModel: a consulta, as tentativas por servidor e o
// registro de cada uma (só para quem pede, como o script das cidades). Fetch de mentira.
// Uma resposta 'pendura' não responde: espera o pedido ser cancelado pelo tempo de espera.
let respostas = [];
let pedidos = [];
globalThis.fetch = async (endereco, opcoes = {}) => {
  const url = new URL(String(endereco));
  if (!url.pathname.endsWith('/interpreter')) throw new Error(`fetch inesperado: ${url}`);
  pedidos.push({ servidor: url.hostname, corpo: decodeURIComponent(String(opcoes.body)), opcoes });
  const proxima = respostas.shift();
  if (proxima === 'pendura')
    return new Promise((_, recusar) =>
      opcoes.signal.addEventListener('abort', () => recusar(opcoes.signal.reason))
    );
  if (proxima instanceof Error) throw proxima;
  const { status = 200, corpo = { elements: [] } } = proxima || {};
  return { ok: status < 400, status, json: async () => corpo };
};

const { RegiaoModel, consultaDosMercados, mapaDoApp } = await import('../src/models/RegiaoModel.js');
const { banco } = await import('../src/config/banco.js');

const MERCADO = { type: 'node', id: 1, lat: -23.5505, lon: -46.6333, tags: { shop: 'supermarket', name: 'Mercado' } };
// Cada teste num ponto diferente, para não reaproveitar a região de outro.
let n = 0;
const ponto = () => ({ lat: -23.5505 - (n += 0.05), lng: -46.6333 });

beforeEach(() => {
  respostas = [];
  pedidos = [];
});

test('a consulta em círculo (forma padrão de consultaDosMercados): [timeout:25] e sem [maxsize]', () => {
  assert.equal(
    consultaDosMercados({ lat: -23.55052, lng: -46.63331 }, 15),
    '[out:json][timeout:25];(nwr[shop=supermarket](around:15150,-23.551,-46.633);nwr[shop=wholesale](around:15150,-23.551,-46.633););out center tags;'
  );
});

test('a consulta em retângulo cobre o círculo inteiro e leva os limites pedidos', () => {
  const consulta = consultaDosMercados({ lat: -23.55, lng: -46.63 }, 15, {
    forma: 'caixa',
    timeoutS: 90,
    maxsize: 134217728
  });
  assert.match(consulta, /^\[out:json\]\[timeout:90\]\[maxsize:134217728\];nwr\["shop"~"\^\(supermarket\|wholesale\)\$"\]\(/);
  assert.match(consulta, /out center tags qt;$/);
  const [sul, oeste, norte, leste] = consulta.match(/\(([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)\)/).slice(1).map(Number);
  // 15,15 km para cada lado: ~0,136° de latitude e ~0,149° de longitude em São Paulo.
  assert.ok(sul < -23.55 - 0.136 && norte > -23.55 + 0.136, `${sul} ${norte}`);
  assert.ok(oeste < -46.63 - 0.148 && leste > -46.63 + 0.148, `${oeste} ${leste}`);
});

test('registrar recebe cada tentativa: servidor, status HTTP ou erro, e tempo', async () => {
  const erroDeRede = new TypeError('fetch failed');
  respostas = [{ status: 504 }, erroDeRede, { corpo: { elements: [MERCADO] } }];
  const linhas = [];
  const mercados = await RegiaoModel.mercadosPerto(ponto(), 5, {
    guardar: false,
    pausaMs: 0,
    registrar: linha => linhas.push(linha)
  });
  assert.equal(mercados.length, 0, 'o mercado ficou longe do ponto novo');
  // 504 (ocupado) repete no overpass-api.de; erro de rede passa para o de reserva.
  assert.deepEqual(
    pedidos.map(pedido => pedido.servidor),
    ['overpass-api.de', 'overpass-api.de', 'overpass.kumi.systems']
  );
  assert.equal(linhas.length, 3);
  assert.match(linhas[0], /^overpass-api\.de: HTTP 504 em \d+,\d s$/);
  assert.equal(linhas[1], 'overpass-api.de: fetch failed');
  assert.match(linhas[2], /^overpass\.kumi\.systems: 1 mercado em \d+,\d s$/);
  // Identificação nova do projeto no User-Agent.
  assert.match(pedidos[0].opcoes.headers['User-Agent'], /\(\+https:\/\/github\.com\/Davimpaulino\/Vera\.Finance\)$/);
});

test('tempo esgotado e "runtime error" do Overpass contam como falha', async () => {
  const esgotado = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  respostas = [
    esgotado,
    { corpo: { elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 26 seconds.' } },
    { status: 429 }
  ];
  const linhas = [];
  const mercados = await RegiaoModel.mercadosPerto(ponto(), 5, {
    guardar: false,
    esperaMs: 40_000,
    registrar: linha => linhas.push(linha)
  });
  assert.equal(mercados, null, 'nenhum servidor respondeu de verdade');
  assert.deepEqual(linhas.slice(0, 2), [
    'overpass-api.de: sem resposta em 40,0 s',
    'overpass.kumi.systems: runtime error: Query timed out in "query" at line 1 after 26 seconds. (0,0 s)'
  ]);
  assert.match(linhas[2], /^overpass-api\.de: HTTP 429 em/);
});

test('o app não passa registrar: nada no console, e quem registra com erro não derruba a consulta', async () => {
  const doConsole = console.error;
  const doLog = console.log;
  const escrito = [];
  console.error = console.log = (...partes) => escrito.push(partes.join(' '));
  try {
    respostas = [{ status: 500 }, { corpo: { elements: [] } }];
    assert.deepEqual(await RegiaoModel.mercadosPerto(ponto(), 5), []);
    respostas = [{ status: 500 }, { corpo: { elements: [] } }];
    const quebrado = () => {
      throw new Error('falhou ao escrever');
    };
    assert.deepEqual(await RegiaoModel.mercadosPerto(ponto(), 5, { guardar: false, registrar: quebrado }), []);
  } finally {
    console.error = doConsole;
    console.log = doLog;
  }
  assert.deepEqual(escrito, []);
  // O app pede o retângulo; até 5 km, com o teto de 25 s.
  assert.match(pedidos[0].corpo, /^data=\[out:json\]\[timeout:25\]\[maxsize:134217728\];nwr\["shop"~/);
});

test('o overpass-api.de ocupado (502, 429, 504) é repetido até 3 vezes antes do servidor de reserva', async () => {
  respostas = [{ status: 502 }, { status: 502 }, { status: 502 }, { corpo: { elements: [] } }];
  const linhas = [];
  const opcoes = { guardar: false, pausaMs: 0, registrar: linha => linhas.push(linha) };
  assert.deepEqual(await RegiaoModel.mercadosPerto(ponto(), 5, opcoes), []);
  assert.deepEqual(
    pedidos.map(pedido => pedido.servidor),
    ['overpass-api.de', 'overpass-api.de', 'overpass-api.de', 'overpass.kumi.systems']
  );

  // Respondeu na segunda vez: nem chega ao de reserva.
  pedidos = [];
  respostas = [{ status: 429 }, { corpo: { elements: [] } }];
  assert.deepEqual(await RegiaoModel.mercadosPerto(ponto(), 5, opcoes), []);
  assert.deepEqual(pedidos.map(pedido => pedido.servidor), ['overpass-api.de', 'overpass-api.de']);

  // Erro que não é "ocupado" (500) não repete: vai direto ao de reserva e volta uma vez.
  pedidos = [];
  respostas = [{ status: 500 }, { status: 502 }, { status: 504 }];
  assert.equal(await RegiaoModel.mercadosPerto(ponto(), 5, opcoes), null);
  assert.deepEqual(
    pedidos.map(pedido => pedido.servidor),
    ['overpass-api.de', 'overpass.kumi.systems', 'overpass-api.de']
  );
});

test('o servidor de reserva espera menos (esperaReservaMs) e a busca para no prazo', async () => {
  respostas = ['pendura', 'pendura', 'pendura'];
  const linhas = [];
  // O timer do AbortSignal.timeout não segura o processo: este segura até o fim da busca.
  const segura = setInterval(() => {}, 1000);
  const mercados = await RegiaoModel.mercadosPerto(ponto(), 5, {
    guardar: false,
    esperaMs: 300,
    esperaReservaMs: 100,
    prazoMs: 450,
    registrar: linha => linhas.push(linha)
  }).finally(() => clearInterval(segura));
  assert.equal(mercados, null);
  // 300 ms no principal, 100 ms no de reserva e o que sobra do prazo (~50 ms) não dá outro pedido.
  assert.deepEqual(linhas, [
    'overpass-api.de: sem resposta em 0,3 s',
    'overpass.kumi.systems: sem resposta em 0,1 s'
  ]);
  assert.equal(pedidos.length, 2);
});

test('o app espera 60 s acima de 5 km (o verificador de CEP usa 15 km) e 25 s até 5 km', async () => {
  // Numa capital, a resposta para 15 km levou de 29 a 41 s no levantamento de 29/11/2026.
  assert.deepEqual(mapaDoApp(15), {
    esperaMs: 60_000,
    esperaReservaMs: 45_000,
    prazoMs: 90_000,
    consulta: { forma: 'caixa', timeoutS: 55, maxsize: 134217728 }
  });
  assert.deepEqual(mapaDoApp(5), {
    esperaMs: 25_000,
    esperaReservaMs: 25_000,
    prazoMs: 55_000,
    consulta: { forma: 'caixa', timeoutS: 25, maxsize: 134217728 }
  });
  respostas = [{ corpo: { elements: [] } }];
  await RegiaoModel.mercadosPerto(ponto(), 15, { guardar: false });
  assert.match(pedidos[0].corpo, /^data=\[out:json\]\[timeout:55\]\[maxsize:134217728\];/);
  assert.ok(pedidos[0].opcoes.signal instanceof AbortSignal);
});

test('os cantos do retângulo não ficam guardados: a região é a mesma do círculo', async () => {
  const centro = { lat: -12.5, lng: -45.5 };
  // A 4,9 km ao norte (dentro) e no canto nordeste, a ~7 km (fora do círculo de 5 km).
  const dentro = { type: 'node', id: 21, lat: -12.456, lon: -45.5, tags: { shop: 'supermarket', name: 'Dentro' } };
  const canto = { type: 'node', id: 22, lat: -12.455, lon: -45.454, tags: { shop: 'supermarket', name: 'Canto' } };
  respostas = [{ corpo: { elements: [dentro, canto] } }];
  const mercados = await RegiaoModel.mercadosPerto(centro, 5);
  assert.deepEqual(mercados.map(mercado => mercado.nome), ['Dentro']);
  // A região é gravada em segundo plano (a resposta não espera o banco): no PostgreSQL a gravação
  // pode chegar depois desta leitura, então espera um pouco por ela.
  const comDentro = regiao =>
    Object.values(regiao.lista || {}).some(mercado => mercado.nome === 'Dentro');
  let guardada;
  for (let tentativa = 0; tentativa < 50 && !guardada; tentativa++) {
    if (tentativa) await new Promise(resolve => setTimeout(resolve, 20));
    guardada = Object.values((await banco.ler('regioes')) || {}).find(comDentro);
  }
  assert.ok(guardada, 'a região foi guardada');
  assert.deepEqual(Object.values(guardada.lista).map(mercado => mercado.nome), ['Dentro']);
});
