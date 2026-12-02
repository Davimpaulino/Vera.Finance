import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import pg from 'pg';

// Orçamento de consultas por rota. Com o banco a ~130 ms de distância (API nos EUA, banco em São
// Paulo), cada ida e volta em série custa 130 ms: o painel fazia 9 (1,2 s) e o cadastro guiado,
// 101 (13,4 s). Este teste conta, em cada rota principal, quantas consultas chegam ao banco e
// quantas delas são em série ("idas": uma consulta que só começa depois de outra terminar conta
// uma ida a mais; consultas em paralelo contam uma só). Passou do combinado, falha: quem mexer na
// rota vê na hora que ela ficou mais lenta.
//
// Conta no adaptador do banco (bancoDoAdaptador), depois do cache do pedido: vale para a memória
// (npm test) e para o PostgreSQL (npm run test:pg), onde também confere as consultas SQL que
// saem pelo driver.

const { usandoPostgres } = await import('./apoio/ambiente.js');
const { handle } = await import('../src/app.js');
const { bancoDoAdaptador } = await import('../src/config/banco.js');
const { popularDadosDeTeste } = await import('./apoio/dadosDeTeste.js');
const { VERSAO_DOS_TERMOS } = await import('../src/config/termos.js');
const { PrecoModel } = await import('../src/models/PrecoModel.js');

// O combinado: consultas no total e idas em série, por rota, medidas na conta de teste (que está
// no modo família: o contexto lê a família antes do resto, uma ida a mais). As rotas que gravam
// respondem com o estado novo (o painel e o sino no novo gasto, o estado da categoria no limite),
// então incluem as leituras desse estado. Antes desta etapa (auditoria de 02/12/2026): painel 18
// consultas e 9 idas, novo gasto 8 e 8 (sem o painel), limite 10 e 10, aporte 13 e 11, cadastro
// guiado 101 e ~103.
const ORCAMENTO = {
  'GET /dashboard': { consultas: 10, idas: 4 },
  'GET /notificacoes': { consultas: 11, idas: 3 },
  'GET /lancamentos': { consultas: 6, idas: 3 },
  'POST /lancamentos (novo gasto)': { consultas: 14, idas: 6 },
  'DELETE /lancamentos/:id (com Prefer)': { consultas: 14, idas: 6 },
  'PATCH /categorias/:id (limite)': { consultas: 8, idas: 5 },
  'POST /metas/:id/aportes': { consultas: 6, idas: 5 },
  'GET /lista': { consultas: 11, idas: 5 },
  'POST /lista (novo item)': { consultas: 13, idas: 6 },
  'PATCH /lista/:id (quantidade)': { consultas: 12, idas: 6 },
  'POST /onboarding (cadastro guiado)': { consultas: 8, idas: 5 },
  'GET /dashboard (conta nova, sem família)': { consultas: 8, idas: 2 }
};

// Sem internet nos testes: mapa, CEP e sites das redes falham na hora.
const fetchDeVerdade = globalThis.fetch;
globalThis.fetch = (endereco, opcoes) =>
  /^https?:\/\/localhost[:/]/.test(String(endereco))
    ? fetchDeVerdade(endereco, opcoes)
    : Promise.reject(new Error('sem internet nos testes'));

// --- Contador ---------------------------------------------------------------------------------

const METODOS = [
  'ler',
  'listar',
  'gravar',
  'atualizar',
  'mesclar',
  'remover',
  'adicionar',
  'atualizarVarios',
  'precosDaDica',
  'familiasComConvite'
];
let relogio = 0;
let medindo = null;

for (const nome of METODOS) {
  const original = bancoDoAdaptador[nome];
  if (typeof original !== 'function') continue;
  bancoDoAdaptador[nome] = function (...argumentos) {
    if (!medindo) return original.apply(this, argumentos);
    const consulta = { nome, inicio: ++relogio, fim: Infinity, caminho: String(argumentos[0]) };
    medindo.consultas.push(consulta);
    const promessa = original.apply(this, argumentos);
    return Promise.resolve(promessa).finally(() => {
      consulta.fim = ++relogio;
    });
  };
}

let sql = 0;
const queryOriginal = pg.Client.prototype.query;
pg.Client.prototype.query = function (...argumentos) {
  if (medindo) {
    sql++;
    if (process.env.ORCAMENTO_DETALHE)
      console.log('  sql:', String(argumentos[0]?.text || argumentos[0]).replace(/\s+/g, ' ').slice(0, 90));
  }
  return queryOriginal.apply(this, argumentos);
};

/** Idas em série: cada consulta está uma ida depois da mais funda que terminou antes dela. */
function idasEmSerie(consultas) {
  const ordenadas = [...consultas].sort((a, b) => a.inicio - b.inicio);
  let maior = 0;
  for (const consulta of ordenadas) {
    consulta.ida =
      1 + Math.max(0, ...ordenadas.filter(antes => antes.fim < consulta.inicio).map(c => c.ida));
    maior = Math.max(maior, consulta.ida);
  }
  return maior;
}

// --- API --------------------------------------------------------------------------------------

let server;
let base;
let token;

async function chamar(method, caminho, corpo, tk = token, extras = {}) {
  const resposta = await fetchDeVerdade(base + caminho, {
    method,
    headers: {
      ...extras,
      'Content-Type': 'application/json',
      ...(tk ? { Authorization: `Bearer ${tk}` } : {})
    },
    body: corpo ? JSON.stringify(corpo) : undefined
  });
  const texto = await resposta.text();
  return { status: resposta.status, body: texto ? JSON.parse(texto) : null };
}

const medidas = [];

/** Chama a rota contando as consultas e confere com o orçamento. */
async function medir(rotulo, method, caminho, corpo, tk = token, extras = {}) {
  // O que ficou rodando do pedido anterior (gravações em segundo plano) não entra na conta.
  await new Promise(resolve => setTimeout(resolve, 30));
  medindo = { consultas: [] };
  sql = 0;
  let resposta;
  try {
    resposta = await chamar(method, caminho, corpo, tk, extras);
  } finally {
    const { consultas } = medindo;
    medindo = null;
    medidas.push({ rotulo, consultas: consultas.length, idas: idasEmSerie(consultas), sql });
    // ORCAMENTO_DETALHE=1 mostra cada consulta da rota, com a ida em que ela saiu.
    if (process.env.ORCAMENTO_DETALHE)
      console.log(
        `\n${rotulo}\n` +
          consultas.map(c => `  ida ${c.ida}: ${c.nome} ${c.caminho.slice(0, 70)}`).join('\n')
      );
  }
  assert.ok(resposta.status < 300, `${rotulo}: ${resposta.status} ${JSON.stringify(resposta.body)}`);
  const medida = medidas.at(-1);
  // ORCAMENTO_SO_MEDIR=1 só mede e mostra (para combinar um orçamento novo).
  if (process.env.ORCAMENTO_SO_MEDIR) return resposta.body;
  const limite = ORCAMENTO[rotulo];
  assert.ok(limite, `sem orçamento para ${rotulo}`);
  assert.ok(
    medida.consultas <= limite.consultas,
    `${rotulo}: ${medida.consultas} consultas (o combinado é até ${limite.consultas})`
  );
  assert.ok(
    medida.idas <= limite.idas,
    `${rotulo}: ${medida.idas} idas em série (o combinado é até ${limite.idas})`
  );
  // No PostgreSQL cada consulta do adaptador é uma consulta SQL (a gravação também).
  if (usandoPostgres)
    assert.ok(
      medida.sql <= medida.consultas,
      `${rotulo}: ${medida.sql} consultas SQL para ${medida.consultas} do adaptador`
    );
  return resposta.body;
}

before(async () => {
  await popularDadosDeTeste();
  server = createServer(handle).listen(0);
  base = `http://localhost:${server.address().port}/api`;
  token = (await chamar('POST', '/auth/entrar', { email: 'demo@exemplo.com', senha: 'vera1234' }, null))
    .body.token;
  // Aquece o que todo processo faz uma vez só (esquema do banco, conta do e-mail em cache).
  await chamar('GET', '/dashboard');
});

after(() => {
  server.close();
  pg.Client.prototype.query = queryOriginal;
});

test('painel, sino e lançamentos cabem no orçamento de consultas', async () => {
  // Sem o cache de 60 s dos preços: a consulta da dica entra na conta.
  PrecoModel.limparCache();
  const painel = await medir('GET /dashboard', 'GET', '/dashboard');
  assert.ok(painel.dica, 'a conta de teste tem dica de preço: a consulta dos preços entra na conta');
  await medir('GET /notificacoes', 'GET', '/notificacoes');
  await medir('GET /lancamentos', 'GET', '/lancamentos?q=&categoria=&tipo=');
});

test('salvar gasto, mudar limite e guardar na meta cabem no orçamento', async () => {
  const { categorias } = (await chamar('GET', '/categorias')).body;
  const comida = categorias.find(c => c.nome === 'Comida');
  const gasto = await medir('POST /lancamentos (novo gasto)', 'POST', '/lancamentos', {
    titulo: 'Padaria',
    valor: 23.5,
    categoriaId: comida.id
  });
  assert.ok(gasto.painel.ultimos.some(l => l.id === gasto.id), 'o painel da resposta já tem o gasto');
  assert.equal(typeof gasto.naoVistas, 'number');

  // Apagar com "Prefer: return=representation" devolve o painel sem o gasto; sem ele, 204.
  const apagado = await medir(
    'DELETE /lancamentos/:id (com Prefer)',
    'DELETE',
    `/lancamentos/${gasto.id}`,
    null,
    token,
    { Prefer: 'return=representation' }
  );
  assert.ok(!apagado.painel.ultimos.some(l => l.id === gasto.id));
  assert.equal(typeof apagado.naoVistas, 'number');
  const outro = (await chamar('POST', '/lancamentos', { titulo: 'Café', valor: 5, categoriaId: comida.id })).body;
  assert.equal((await chamar('DELETE', `/lancamentos/${outro.id}`)).status, 204);

  const limite = await medir('PATCH /categorias/:id (limite)', 'PATCH', `/categorias/${comida.id}`, {
    limite: 1700
  });
  assert.equal(limite.estado.limite, 1700);

  const { metas } = (await chamar('GET', '/metas')).body;
  await medir('POST /metas/:id/aportes', 'POST', `/metas/${metas[0].id}/aportes`, { valor: 10 });
});

test('lista de compras cabe no orçamento', async () => {
  await medir('GET /lista', 'GET', '/lista');
  const lista = await medir('POST /lista (novo item)', 'POST', '/lista', { nome: 'Arroz' });
  const item = lista.itens.find(i => i.nome === 'Arroz');
  await medir('PATCH /lista/:id (quantidade)', 'PATCH', `/lista/${item.id}`, { qtd: 2 });
});

test('cadastro guiado cabe no orçamento (eram 101 consultas em série)', async () => {
  const cadastro = await chamar(
    'POST',
    '/auth/cadastrar',
    {
      nome: 'Pessoa do Orçamento',
      email: 'orcamento@exemplo.com',
      senha: 'senha-bem-grande-123',
      aceite: { versao: VERSAO_DOS_TERMOS }
    },
    null
  );
  assert.equal(cadastro.status, 201, JSON.stringify(cadastro.body));
  const novo = cadastro.body.token;
  const perfil = await medir(
    'POST /onboarding (cadastro guiado)',
    'POST',
    '/onboarding',
    {
      renda: { rendaFixa: 5000, rendaVariavel: 800, diaVirada: 5, frequencia: 'Uma vez por mês' },
      fixos: [
        { nome: 'Aluguel', categoria: 'Casa', icon: 'house', dia: 1, valor: 1500 },
        { nome: 'Internet', categoria: 'Casa', icon: 'wifi', dia: 1, valor: 100 },
        { nome: 'Luz e água', categoria: 'Casa', icon: 'zap', dia: 20, valor: 200 },
        { nome: 'Curso', categoria: 'Educação', icon: 'graduation-cap', dia: 1, valor: 300 }
      ],
      categorias: [
        { nome: 'Comida', icon: 'shopping-basket', limite: 1200 },
        { nome: 'Transporte', icon: 'car', limite: 300 },
        { nome: 'Rolê', icon: 'beer', limite: 400 },
        { nome: 'Saúde', icon: 'pill', limite: 300 },
        { nome: 'Guardar', icon: 'target', limite: 1000, reserva: true }
      ],
      local: { cep: '', cidade: '', raioKm: 5, mercados: [] },
      plano: 'gratis'
    },
    novo
  );
  assert.equal(perfil.onboardingCompleto, true);
  // O cadastro abriu o ciclo: categorias dos fixos criadas e os lançamentos recorrentes gravados.
  const { categorias, reservas } = (await chamar('GET', '/categorias', null, novo)).body;
  assert.deepEqual(
    categorias.concat(reservas).map(c => c.nome).sort(),
    ['Casa', 'Comida', 'Educação', 'Guardar', 'Rolê', 'Saúde', 'Transporte']
  );
  const { stats } = (await chamar('GET', '/lancamentos', null, novo)).body;
  assert.equal(stats.entradas, 5000);
  // Conta sem família e sem mercado: perfil e uma leva em paralelo, e nada de preço.
  await medir('GET /dashboard (conta nova, sem família)', 'GET', '/dashboard', null, novo);
});

test('tabela das medidas (aparece no relatório do teste)', t => {
  for (const { rotulo, consultas, idas, sql: consultasSql } of medidas)
    t.diagnostic(
      `${rotulo}: ${consultas} consultas, ${idas} idas em série` +
        (usandoPostgres ? `, ${consultasSql} SQL` : '') +
        (ORCAMENTO[rotulo]
          ? ` (orçamento ${ORCAMENTO[rotulo].consultas}/${ORCAMENTO[rotulo].idas})`
          : '')
    );
  if (!process.env.ORCAMENTO_SO_MEDIR)
    assert.equal(medidas.length, Object.keys(ORCAMENTO).length);
});
