import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import {
  partesDoCaminho,
  gerarId,
  limparValor,
  achatarEmCaminhos,
  filhosComId,
  vazio,
  podar
} from './caminhos.js';

// Adaptador PostgreSQL com a mesma interface do bancoMemoria.js (que imita o Firebase Realtime
// Database): os models continuam falando em caminhos ("usuarios/<uid>/lista/<id>") e aqui cada
// caminho vira uma linha de uma tabela própria. Caminhos mais fundos que a linha (um campo do
// perfil, um campo de um item) são lidos e gravados dentro do jsonb da linha.
//
// O comportamento é o da memória, menos isto (test/bancoPostgres.test.js fixa cada ponto):
// - Valor simples (texto, número) num galho, como usuarios/<uid>/lista, dá erro: o galho é feito
//   de linhas e não tem onde guardar um valor solto. A memória aceita.
// - A ordem das chaves dentro de um documento não é guardada (o jsonb reordena); o conteúdo é.
// - Um galho volta com os ids em ordem de chave, como no Firebase: os que são números primeiro,
//   em ordem numérica, e depois os demais byte a byte ("B" antes de "a"). A memória segue a
//   ordem de inserção.
// - Um galho com ids 0, 1, 2... volta como lista, como no Firebase. É o que fica de gravar uma
//   lista ali, então gravar e ler devolve a mesma lista que a memória.

const SQL_DO_ESQUEMA = readFileSync(new URL('./esquema.sql', import.meta.url), 'utf8');

// Coleções de usuarios/<uid>/ guardadas em itens_usuario. Outro nome cai em "documentos".
export const COLECOES_DO_USUARIO = new Set([
  'categorias',
  'lancamentos',
  'lista',
  'metas',
  'notas',
  'fixos'
]);

// Coleções da raiz com tabela própria, e o nome da coluna da chave.
export const TABELAS_DA_RAIZ = {
  contas: 'chave',
  credenciais: 'chave',
  regioes: 'chave',
  familias: 'id',
  mercados: 'id',
  precos: 'id',
  interessados: 'id',
  exclusoes: 'uid'
};

// Número fixo qualquer: dois servidores subindo juntos não criam as tabelas ao mesmo tempo.
const TRAVA_DO_ESQUEMA = 7_341_112;
const ERROS_DE_CONCORRENCIA = new Set(['40P01', '40001']);
// Teto de linhas de cada parte da consulta da dica de preço (precosDaDica).
const LIMITE_DA_DICA = 5000;

/**
 * Opções do pool a partir da DATABASE_URL (sslmode=require liga o SSL).
 * PGSSL, opcional, manda no SSL: "disable", "no-verify" ou "require".
 */
export function opcoesDeConexao(url, pgssl = process.env.PGSSL) {
  const endereco = new URL(url);
  const modoDaUrl = (endereco.searchParams.get('sslmode') || '').toLowerCase();
  const modo = (pgssl || modoDaUrl).toLowerCase();
  // O SSL é decidido aqui, então a URL vai sem ele (o pg avisa quando recebe "require").
  for (const parametro of ['sslmode', 'ssl', 'channel_binding', 'uselibpqcompat'])
    endereco.searchParams.delete(parametro);
  let ssl;
  if (['', 'disable', 'false', '0', 'allow'].includes(modo)) ssl = false;
  else if (modo === 'no-verify') ssl = { rejectUnauthorized: false };
  else ssl = { rejectUnauthorized: true };
  return {
    connectionString: endereco.toString(),
    ssl,
    max: Number(process.env.PGPOOL_MAX) || 10,
    // Conexão parada fica aberta por 5 minutos (PGPOOL_OCIOSO_MS): abrir outra custa umas cinco
    // idas e voltas (TCP, TLS, autenticação), ~0,65 s com o banco a 130 ms. Com 30 s, o primeiro
    // toque depois de uma pausa abria uma conexão nova para cada consulta em paralelo.
    idleTimeoutMillis: Number(process.env.PGPOOL_OCIOSO_MS) || 5 * 60 * 1000,
    // Mantém a conexão viva nos roteadores do caminho enquanto ela espera.
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    // Deixa scripts e testes terminarem sozinhos quando ninguém mais usa o banco.
    allowExitOnIdle: true
  };
}

// --- Onde cada caminho mora -----------------------------------------------------------------

const documentoDaRaiz = (tabela, chave) => ({
  tabela,
  colunas: [TABELAS_DA_RAIZ[tabela]],
  chaves: [chave],
  coluna: 'dados'
});
const documentoReserva = caminho => ({
  tabela: 'documentos',
  colunas: ['caminho'],
  chaves: [caminho],
  coluna: 'dados'
});

/**
 * Traduz as partes de um caminho em { doc, sub } (uma linha e o trecho dentro do jsonb) ou
 * { nivel } (um "galho" acima das linhas: a raiz, todos os usuários, uma coleção...).
 */
export function localizar(partes) {
  if (!partes.length) return { nivel: 'raiz' };
  const [topo] = partes;
  if (topo === 'usuarios') {
    if (partes.length === 1) return { nivel: 'usuarios' };
    const uid = partes[1];
    if (partes.length === 2) return { nivel: 'usuario', uid };
    const filho = partes[2];
    if (filho === 'perfil')
      return {
        doc: { tabela: 'usuarios', colunas: ['uid'], chaves: [uid], coluna: 'perfil' },
        sub: partes.slice(3)
      };
    if (COLECOES_DO_USUARIO.has(filho)) {
      if (partes.length === 3) return { nivel: 'colecaoDoUsuario', uid, colecao: filho };
      return {
        doc: {
          tabela: 'itens_usuario',
          colunas: ['usuario_id', 'colecao', 'id'],
          chaves: [uid, filho, partes[3]],
          coluna: 'dados'
        },
        sub: partes.slice(4)
      };
    }
    return { doc: documentoReserva(partes.slice(0, 3).join('/')), sub: partes.slice(3) };
  }
  // hasOwn: "constructor" ou "toString" não são tabelas, mesmo existindo em todo objeto.
  if (Object.hasOwn(TABELAS_DA_RAIZ, topo)) {
    if (partes.length === 1) return { nivel: 'tabela', tabela: topo };
    return { doc: documentoDaRaiz(topo, partes[1]), sub: partes.slice(2) };
  }
  return { doc: documentoReserva(topo), sub: partes.slice(1) };
}

const identidade = doc => `${doc.tabela}|${doc.coluna}|${JSON.stringify(doc.chaves)}`;

// Só desce por chaves do próprio dado: "constructor" num perfil sem esse campo é null.
const filhoProprio = (no, parte) =>
  no != null && Object.hasOwn(Object(no), parte) ? no[parte] : undefined;

function descer(valor, sub) {
  const achado = sub.reduce(filhoProprio, valor);
  return achado === undefined ? null : achado;
}

/**
 * Monta um galho a partir de pares [id, valor]; null quando não há nenhum. Com ids 0, 1, 2...
 * volta uma lista, como o Firebase faz com o que foi gravado como lista.
 */
function galho(pares) {
  if (!pares.length) return null;
  // Object.keys põe os ids numéricos primeiro, em ordem numérica.
  const objeto = Object.fromEntries(pares);
  const ids = Object.keys(objeto);
  return ids.every((id, i) => id === String(i)) ? Object.values(objeto) : objeto;
}

// --- SQL -------------------------------------------------------------------------------------

async function carregarDoc(executor, doc) {
  const filtro = doc.colunas.map((coluna, i) => `${coluna} = $${i + 1}`).join(' and ');
  const { rows } = await executor.query(
    `select ${doc.coluna} as valor from ${doc.tabela} where ${filtro}`,
    doc.chaves
  );
  return rows.length ? rows[0].valor : null;
}

const comPrefixo = 'left(caminho, length($1)) = $1';

async function montarUsuarios(executor, uid) {
  const filtro = uid === undefined ? '' : 'where uid = $1';
  const filtroItens = uid === undefined ? '' : 'where usuario_id = $1';
  const parametros = uid === undefined ? [] : [uid];
  const prefixo = uid === undefined ? 'usuarios/' : `usuarios/${uid}/`;
  const [perfis, itens, reservas] = await Promise.all([
    executor.query(
      `select uid, perfil from usuarios ${filtro} order by uid collate "C"`,
      parametros
    ),
    executor.query(
      `select usuario_id, colecao, id, dados from itens_usuario ${filtroItens}
       order by usuario_id collate "C", colecao collate "C", id collate "C"`,
      parametros
    ),
    executor.query(
      `select caminho, dados from documentos where ${comPrefixo} order by caminho collate "C"`,
      [prefixo]
    )
  ]);
  // Map em vez de objeto: o id vem do banco e não pode cair numa propriedade herdada.
  const usuarios = new Map();
  const doUsuario = dono => {
    if (!usuarios.has(dono)) usuarios.set(dono, new Map());
    return usuarios.get(dono);
  };
  perfis.rows.forEach(linha => {
    if (!vazio(linha.perfil)) doUsuario(linha.uid).set('perfil', linha.perfil);
  });
  itens.rows.forEach(linha => {
    const pessoa = doUsuario(linha.usuario_id);
    if (!pessoa.has(linha.colecao)) pessoa.set(linha.colecao, []);
    pessoa.get(linha.colecao).push([linha.id, linha.dados]);
  });
  reservas.rows.forEach(linha => {
    const [, dono, nome] = linha.caminho.split('/');
    doUsuario(dono).set(nome, linha.dados);
  });
  // uid -> tudo da pessoa, já montado.
  return new Map(
    [...usuarios].map(([dono, pessoa]) => [
      dono,
      galho(
        [...pessoa].map(([nome, valor]) => [
          nome,
          COLECOES_DO_USUARIO.has(nome) ? galho(valor) : valor
        ])
      )
    ])
  );
}

async function montarTabela(executor, tabela) {
  const coluna = TABELAS_DA_RAIZ[tabela];
  const { rows } = await executor.query(
    `select ${coluna} as chave, dados from ${tabela} order by ${coluna} collate "C"`
  );
  return galho(rows.map(linha => [linha.chave, linha.dados]));
}

async function montarGalho(executor, alvo) {
  if (alvo.nivel === 'tabela') return montarTabela(executor, alvo.tabela);
  if (alvo.nivel === 'colecaoDoUsuario') {
    const { rows } = await executor.query(
      `select id, dados from itens_usuario where usuario_id = $1 and colecao = $2
       order by id collate "C"`,
      [alvo.uid, alvo.colecao]
    );
    return galho(rows.map(linha => [linha.id, linha.dados]));
  }
  if (alvo.nivel === 'usuario')
    return (await montarUsuarios(executor, alvo.uid)).get(alvo.uid) ?? null;
  if (alvo.nivel === 'usuarios') return galho([...(await montarUsuarios(executor))]);
  // Raiz: tudo, como o export do Firebase.
  const raiz = [['usuarios', galho([...(await montarUsuarios(executor))])]];
  for (const tabela of Object.keys(TABELAS_DA_RAIZ))
    raiz.push([tabela, await montarTabela(executor, tabela)]);
  const { rows } = await executor.query(
    `select caminho, dados from documentos where position('/' in caminho) = 0
     order by caminho collate "C"`
  );
  rows.forEach(linha => raiz.push([linha.caminho, linha.dados]));
  // Raiz vazia é {} (e não null), igual ao bancoMemoria.
  return Object.fromEntries(raiz.filter(([, valor]) => !vazio(valor)));
}

/**
 * Desdobra [caminho, valor] em passos: escrever num documento ({ doc, sub, valor }) ou limpar
 * um galho ({ galho }). Não usa o banco: caminho ou valor inválido falha antes de começar.
 */
function planejar(entradas) {
  const passos = [];
  function desdobrar(partes, valor) {
    const alvo = localizar(partes);
    if (alvo.doc) {
      passos.push({ doc: alvo.doc, sub: alvo.sub, valor });
      return;
    }
    // Gravar num galho substitui tudo o que há embaixo dele.
    const podado = podar(limparValor(valor));
    if (!vazio(podado) && typeof podado !== 'object')
      throw new Error(`Não dá para gravar um valor simples em /${partes.join('/')}.`);
    passos.push({ galho: alvo });
    for (const [chave, filho] of Object.entries(podado || {})) desdobrar([...partes, chave], filho);
  }
  for (const [caminho, valor] of entradas) desdobrar(partesDoCaminho(caminho), valor);
  return passos;
}

// Trava de um documento: 64 bits do sha256 da identidade, no formato do pg_advisory_xact_lock.
const chaveDaTrava = doc =>
  createHash('sha256').update(identidade(doc)).digest().readBigInt64BE(0);

// Ordem das chaves dentro de um lote: a mesma em todas as gravações, para uma não travar a outra.
const chaveDeOrdem = doc => doc.chaves.join('\u0000');

/**
 * O galho como vera_remover_galho (esquema.sql) espera. A raiz vira um passo por pedaço: as
 * pessoas, cada tabela da raiz e a reserva.
 */
function passosDoGalho(alvo) {
  if (alvo.nivel === 'raiz')
    return [
      { nivel: 'usuarios' },
      ...Object.keys(TABELAS_DA_RAIZ).map(tabela => ({ nivel: 'tabela', tabela })),
      { nivel: 'documentos' }
    ];
  return [alvo];
}

/**
 * Monta a chamada de vera_gravar (esquema.sql): as travas de todos os documentos, em ordem
 * crescente, e os lotes na ordem dos passos. Entre um galho e outro, as escritas num mesmo
 * documento viram uma lista de operações (o banco aplica uma depois da outra na própria linha) e
 * os documentos de uma tabela vão juntos. Só precisa da linha atual o documento cuja primeira
 * escrita é num trecho dele; uma gravação inteira no meio descarta o que veio antes.
 */
export function montarLotes(passos) {
  const travas = [
    ...new Set(passos.filter(passo => passo.doc).map(passo => chaveDaTrava(passo.doc)))
  ];
  // Sempre em ordem crescente: duas transações com documentos em comum não se travam.
  travas.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const lotes = [];
  let pendentes = new Map();
  const descarregar = () => {
    const porTabela = new Map();
    for (const atual of pendentes.values()) {
      if (!porTabela.has(atual.doc.tabela)) porTabela.set(atual.doc.tabela, []);
      porTabela.get(atual.doc.tabela).push(atual);
    }
    for (const [tabela, docs] of porTabela) {
      docs.sort((a, b) => {
        const x = chaveDeOrdem(a.doc);
        const y = chaveDeOrdem(b.doc);
        return x < y ? -1 : x > y ? 1 : 0;
      });
      lotes.push({ tabela, docs: docs.map(({ doc, ler, ops }) => ({ chaves: doc.chaves, ler, ops })) });
    }
    pendentes = new Map();
  };
  for (const passo of passos) {
    if (passo.galho) {
      descarregar();
      passosDoGalho(passo.galho).forEach(galho => lotes.push({ galho }));
      continue;
    }
    const id = identidade(passo.doc);
    // O valor vai podado, como o bancoMemoria grava; null é "apagar".
    const podado = podar(limparValor(passo.valor));
    const op = [passo.sub, vazio(podado) ? null : podado];
    const atual = pendentes.get(id);
    if (!atual) pendentes.set(id, { doc: passo.doc, ler: passo.sub.length > 0, ops: [op] });
    else if (!passo.sub.length) Object.assign(atual, { ler: false, ops: [op] });
    else atual.ops.push(op);
  }
  descarregar();
  return { travas: travas.map(String), lotes };
}

// --- O banco ---------------------------------------------------------------------------------

export function criarBancoPostgres({ url, ssl } = {}) {
  if (!url) throw new Error('DATABASE_URL não configurada.');
  const pool = new pg.Pool(opcoesDeConexao(url, ssl));
  // Uma conexão parada que cai não pode derrubar o servidor: o pool abre outra.
  pool.on('error', erro => console.error('[postgres]', erro.message));

  async function emTransacao(trabalho, tentativas = 3) {
    const cliente = await pool.connect();
    try {
      await cliente.query('begin');
      const resultado = await trabalho(cliente);
      await cliente.query('commit');
      return resultado;
    } catch (erro) {
      await cliente.query('rollback').catch(() => {});
      if (tentativas > 1 && ERROS_DE_CONCORRENCIA.has(erro.code))
        return emTransacao(trabalho, tentativas - 1);
      throw erro;
    } finally {
      cliente.release();
    }
  }

  let preparo = null;
  const pronto = () =>
    (preparo ||= emTransacao(async cliente => {
      await cliente.query('select pg_advisory_xact_lock($1)', [TRAVA_DO_ESQUEMA]);
      await cliente.query(SQL_DO_ESQUEMA);
    }).catch(erro => {
      preparo = null;
      throw erro;
    }));

  /**
   * Aplica uma lista de [caminho, valor] na ordem, como o bancoMemoria faria, numa ida só ao
   * banco: a chamada de vera_gravar é uma transação (tudo ou nada) e trava os documentos.
   * Conflito de concorrência (deadlock) tenta de novo, como antes.
   */
  async function aplicarTudo(entradas) {
    const { travas, lotes } = montarLotes(planejar(entradas));
    if (!lotes.length) return;
    await pronto();
    const corpo = JSON.stringify(lotes);
    for (let tentativa = 1; ; tentativa++) {
      try {
        await pool.query('select vera_gravar($1::bigint[], $2::jsonb)', [travas, corpo]);
        return;
      } catch (erro) {
        if (tentativa >= 3 || !ERROS_DE_CONCORRENCIA.has(erro.code)) throw erro;
      }
    }
  }

  const banco = {
    async ler(caminho) {
      await pronto();
      const alvo = localizar(partesDoCaminho(caminho));
      if (alvo.doc) return descer(await carregarDoc(pool, alvo.doc), alvo.sub);
      return montarGalho(pool, alvo);
    },
    gravar: (caminho, valor) => aplicarTudo([[caminho, valor]]),
    atualizar: (caminho, campos) =>
      aplicarTudo(Object.entries(campos).map(([chave, valor]) => [`${caminho}/${chave}`, valor])),
    mesclar: (caminho, objeto) => banco.atualizar(caminho, achatarEmCaminhos(objeto)),
    remover: caminho => aplicarTudo([[caminho, null]]),
    async adicionar(caminho, valor) {
      const id = gerarId();
      await banco.gravar(`${caminho}/${id}`, valor);
      return id;
    },
    async listar(caminho) {
      return filhosComId(await banco.ler(caminho));
    },
    atualizarVarios: mapaDeCaminhos => aplicarTudo(Object.entries(mapaDeCaminhos)),

    /**
     * Só os preços que a dica do painel e do sino usa (ComparacaoModel.dica), em vez da tabela
     * inteira: todos os do mercado de sempre e, dos produtos que ele tem pelo menos duas vezes,
     * os de `desde` para cá nos mercados do raio. Pelo índice de (mercado_id, data), com um teto
     * de linhas em cada parte. Vem na ordem da tabela inteira (id, byte a byte), como o listar.
     * Fora da interface comum: o PrecoModel lê a tabela inteira nos outros bancos.
     */
    async precosDaDica({ mercadoId, mercadoIds, desde, limite = LIMITE_DA_DICA }) {
      await pronto();
      const { rows } = await pool.query(
        `with habitual as (
           select id, dados from precos where mercado_id = $1 order by data desc limit $4
         ), produtos as (
           select dados ->> 'produto' as produto from habitual group by 1 having count(*) >= 2
         ), recentes as (
           select p.id, p.dados from precos p
           where p.mercado_id = any($2::text[]) and p.mercado_id <> $1 and p.data >= $3
             and p.dados ->> 'produto' in (select produto from produtos)
           order by p.data desc limit $4
         )
         select id, dados from (
           select id, dados from habitual union all select id, dados from recentes
         ) as juntos
         order by id collate "C"`,
        [mercadoId, mercadoIds, desde, limite]
      );
      return rows.map(linha => ({ id: linha.id, ...linha.dados }));
    },

    /**
     * Famílias com convite pendente para o e-mail, pelo índice de convitesEmails, em vez de ler
     * todas as famílias de todo mundo (o sino e "meus convites" faziam isso). Mesma ordem do
     * listar. Fora da interface comum, como precosDaDica.
     */
    async familiasComConvite(email) {
      await pronto();
      const { rows } = await pool.query(
        `select id, dados from familias where dados -> 'convitesEmails' ? $1
         order by id collate "C"`,
        [email]
      );
      return rows.map(linha => ({ id: linha.id, ...linha.dados }));
    },
    // Fora da interface comum: usados pelo script de migração e pelos testes.
    preparar: pronto,
    fechar: () => pool.end()
  };
  return banco;
}
