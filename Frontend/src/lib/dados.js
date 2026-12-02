import { api } from '../services/api.js';

// Respostas GET do app guardadas na memória da aba, por caminho da API ("/dashboard",
// "/metas"...). Voltar a uma tela mostra na hora o que ela tinha e confere com a API por trás
// (stale-while-revalidate); passar o mouse num item do menu já pede os dados da tela. As gravações
// trocam o dado guardado pelo estado novo que a API devolve, ou por uma conta feita aqui enquanto a
// resposta não chega (otimista), desfeita se der erro.
//
// Fica só na memória: some ao recarregar a página e ao sair da conta (esquecerTudo).

// Depois disso o dado guardado continua aparecendo, mas a tela confere com a API ao abrir.
export const VALIDADE_MS = 30_000;

const entradas = new Map();

function entrada(caminho) {
  let atual = entradas.get(caminho);
  if (!atual) {
    // versao: muda a cada troca local do dado. Uma busca que começou antes de uma troca não
    // sobrescreve o que a troca pôs (a resposta dela é de antes da gravação).
    atual = { dados: undefined, em: 0, velho: false, versao: 0, promessa: null, ouvintes: new Set() };
    entradas.set(caminho, atual);
  }
  return atual;
}

function avisar(atual) {
  atual.ouvintes.forEach(ouvinte => ouvinte());
}

/** O dado guardado do caminho, ou undefined. */
export function guardado(caminho) {
  return entradas.get(caminho)?.dados;
}

/** O dado guardado está velho (marcado ou passou da validade) ou não existe. */
export function precisaBuscar(caminho) {
  const atual = entradas.get(caminho);
  return !atual || atual.dados === undefined || atual.velho || Date.now() - atual.em > VALIDADE_MS;
}

/**
 * Pede o caminho à API e guarda a resposta. Dois pedidos do mesmo caminho ao mesmo tempo viram
 * um só. Devolve o dado (o guardado, se uma troca local passou na frente da resposta).
 */
export function buscar(caminho) {
  const atual = entrada(caminho);
  if (atual.promessa) return atual.promessa;
  const versao = atual.versao;
  const promessa = api
    .get(caminho)
    .then(dados => {
      if (atual.versao === versao) {
        atual.dados = dados;
        atual.em = Date.now();
        atual.velho = false;
        avisar(atual);
      }
      return atual.dados;
    })
    .finally(() => {
      if (atual.promessa === promessa) atual.promessa = null;
    });
  atual.promessa = promessa;
  return promessa;
}

/** Pede o caminho se o guardado estiver velho; erro não aparece (a tela pede de novo ao abrir). */
export function preCarregar(caminho) {
  if (caminho && precisaBuscar(caminho)) buscar(caminho).catch(() => {});
}

/** Guarda um dado que chegou de outro jeito (a resposta de uma gravação). */
export function gravar(caminho, dados) {
  const atual = entrada(caminho);
  atual.dados = dados;
  atual.em = Date.now();
  atual.velho = false;
  atual.versao++;
  avisar(atual);
}

/**
 * Troca local do dado guardado (conta otimista). `mudar` recebe o dado e devolve o novo. Devolve
 * a função que desfaz a troca (se ninguém trocou de novo depois). Sem dado guardado, não faz nada.
 */
export function alterar(caminho, mudar) {
  const atual = entradas.get(caminho);
  if (!atual || atual.dados === undefined || atual.dados === null) return () => {};
  const antes = atual.dados;
  const depois = mudar(antes);
  atual.dados = depois;
  atual.versao++;
  avisar(atual);
  return () => {
    if (atual.dados !== depois) return;
    atual.dados = antes;
    atual.versao++;
    avisar(atual);
  };
}

/**
 * Marca como velhos os caminhos guardados que passam no filtro (todos, sem filtro). Os que estão
 * na tela agora são conferidos com a API por trás; os outros, quando a tela abrir.
 */
export function envelhecer(filtro = () => true) {
  for (const [caminho, atual] of entradas) {
    if (!filtro(caminho)) continue;
    atual.velho = true;
    if (atual.ouvintes.size) buscar(caminho).catch(() => {});
  }
}

/** Avisa `ouvinte` quando o dado do caminho mudar. Devolve a função que cancela. */
export function assinar(caminho, ouvinte) {
  const atual = entrada(caminho);
  atual.ouvintes.add(ouvinte);
  return () => atual.ouvintes.delete(ouvinte);
}

/** Esquece tudo (ao sair da conta: o próximo a entrar nesta aba não vê nada do anterior). */
export function esquecerTudo() {
  entradas.forEach(atual => atual.versao++);
  entradas.clear();
}
