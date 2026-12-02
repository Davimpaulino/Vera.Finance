import { AsyncLocalStorage } from 'node:async_hooks';
import { filhosComId, partesDoCaminho } from './caminhos.js';

// Cache de leituras de um pedido só. Numa mesma rota, o mesmo dado era lido várias vezes: o
// perfil no aceite dos termos e de novo no contexto; categorias, lançamentos e gastos fixos nos
// recorrentes e de novo no resumo de cada ciclo (o painel lia todos os lançamentos três vezes).
// Com o banco a 130 ms, cada leitura repetida custava uma ida e volta.
//
// Regras, para nunca devolver dado velho:
// - vale só dentro do pedido (app.js abre um por pedido) e acaba quando a resposta sai;
// - guarda os caminhos de pessoa (usuarios/...), a tabela de mercados e uma família; tabelas como
//   precos e regioes são grandes ou já têm o cache delas nos models;
// - uma gravação feita no pedido tira do cache o caminho gravado, o que está embaixo e o que
//   está acima dele (antes e depois de gravar);
// - cada leitura devolve uma cópia: quem altera o objeto lido não altera o dos outros.

const armazem = new AsyncLocalStorage();

/** Roda `trabalho` com um cache de leituras novo, que só vale até ele terminar. */
export async function comCacheDoPedido(trabalho) {
  const cache = { leituras: new Map(), aberto: true };
  try {
    return await armazem.run(cache, trabalho);
  } finally {
    cache.aberto = false;
    cache.leituras.clear();
  }
}

const cacheAberto = () => {
  const cache = armazem.getStore();
  return cache?.aberto ? cache : null;
};

// Fora das pessoas, só a tabela de mercados (o painel e o sino leem no mesmo pedido) e uma
// família (o contexto lê a do dono).
const guardavel = partes =>
  (partes[0] === 'usuarios' && partes.length >= 3) ||
  (partes[0] === 'mercados' && partes.length === 1) ||
  (partes[0] === 'familias' && partes.length === 2);

function chaveDoCaminho(caminho) {
  try {
    const partes = partesDoCaminho(caminho);
    return guardavel(partes) ? partes.join('/') : null;
  } catch {
    // Caminho inválido: o banco recusa com a mensagem certa.
    return null;
  }
}

const GRAVACOES = ['gravar', 'atualizar', 'mesclar', 'remover', 'adicionar', 'atualizarVarios'];

/** Caminhos que uma gravação mexe: o mapa inteiro no atualizarVarios, o primeiro nos outros. */
const caminhosDaGravacao = (nome, argumentos) =>
  nome === 'atualizarVarios' ? Object.keys(argumentos[0] || {}) : [argumentos[0]];

/**
 * Tira do cache o que a gravação pode ter mudado: o próprio caminho, o que está embaixo dele e
 * o que está acima (uma coleção lida inteira contém o item gravado). O resto continua valendo:
 * gravar um lançamento não obriga a ler de novo as categorias. Caminho que não dá para entender
 * esvazia o cache inteiro.
 */
function esquecer(cache, caminhos) {
  for (const caminho of caminhos) {
    let gravado;
    try {
      gravado = partesDoCaminho(caminho).join('/');
    } catch {
      cache.leituras.clear();
      return;
    }
    if (!gravado) {
      cache.leituras.clear();
      return;
    }
    for (const chave of [...cache.leituras.keys()])
      if (
        chave === gravado ||
        chave.startsWith(`${gravado}/`) ||
        gravado.startsWith(`${chave}/`)
      )
        cache.leituras.delete(chave);
  }
}

/** O mesmo banco, com as leituras de pessoa guardadas por pedido. */
export function comLeiturasPorPedido(banco) {
  async function ler(caminho) {
    const cache = cacheAberto();
    const chave = cache && chaveDoCaminho(caminho);
    if (!chave) return banco.ler(caminho);
    let leitura = cache.leituras.get(chave);
    if (!leitura) {
      leitura = banco.ler(caminho);
      cache.leituras.set(chave, leitura);
      // Uma leitura que falhou não fica guardada: a próxima tenta de novo.
      leitura.catch(() => {
        if (cache.leituras.get(chave) === leitura) cache.leituras.delete(chave);
      });
    }
    const valor = await leitura;
    return valor === null || typeof valor !== 'object' ? valor : structuredClone(valor);
  }

  // Os outros métodos do adaptador (preparar, fechar, as consultas próprias do PostgreSQL) passam
  // direto, procurados na hora da chamada.
  const envolvido = {};
  for (const [nome, valor] of Object.entries(banco))
    envolvido[nome] =
      typeof valor === 'function' ? (...argumentos) => banco[nome](...argumentos) : valor;
  envolvido.ler = ler;
  envolvido.listar = async caminho => filhosComId(await ler(caminho));
  for (const nome of GRAVACOES) {
    envolvido[nome] = async (...argumentos) => {
      const cache = cacheAberto();
      const caminhos = cache ? caminhosDaGravacao(nome, argumentos) : [];
      if (cache) esquecer(cache, caminhos);
      try {
        return await banco[nome](...argumentos);
      } finally {
        // Uma leitura que começou durante a gravação pode ter visto o dado de antes.
        if (cache) esquecer(cache, caminhos);
      }
    };
  }
  return envolvido;
}
