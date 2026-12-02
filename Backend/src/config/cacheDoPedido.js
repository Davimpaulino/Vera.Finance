import { AsyncLocalStorage } from 'node:async_hooks';
import { filhosComId, partesDoCaminho } from './caminhos.js';

// Cache de leituras de um pedido só. Numa mesma rota, o mesmo dado era lido várias vezes: o
// perfil no aceite dos termos e de novo no contexto; categorias, lançamentos e gastos fixos nos
// recorrentes e de novo no resumo de cada ciclo (o painel lia todos os lançamentos três vezes).
// Com o banco a 130 ms, cada leitura repetida custava uma ida e volta.
//
// Regras, para nunca devolver dado velho:
// - vale só dentro do pedido (app.js abre um por pedido) e acaba quando a resposta sai;
// - guarda só os caminhos de pessoa (usuarios/...): tabelas da raiz como precos e mercados são
//   grandes e já têm o cache delas nos models;
// - qualquer gravação feita no pedido esvazia o cache (antes e depois de gravar);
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

function chaveDoCaminho(caminho) {
  try {
    const partes = partesDoCaminho(caminho);
    return partes[0] === 'usuarios' && partes.length >= 3 ? partes.join('/') : null;
  } catch {
    // Caminho inválido: o banco recusa com a mensagem certa.
    return null;
  }
}

const GRAVACOES = ['gravar', 'atualizar', 'mesclar', 'remover', 'adicionar', 'atualizarVarios'];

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

  const envolvido = { ...banco, ler, listar: async caminho => filhosComId(await ler(caminho)) };
  for (const nome of GRAVACOES) {
    envolvido[nome] = async (...argumentos) => {
      const cache = cacheAberto();
      cache?.leituras.clear();
      try {
        return await banco[nome](...argumentos);
      } finally {
        // Uma leitura que começou durante a gravação pode ter visto o dado de antes.
        cache?.leituras.clear();
      }
    };
  }
  return envolvido;
}
