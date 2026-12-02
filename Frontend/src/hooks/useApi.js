import { createContext, useCallback, useContext, useEffect, useReducer, useRef, useState } from 'react';
import { assinar, buscar, gravar, guardado, precisaBuscar } from '../lib/dados.js';

// Respostas já conhecidas por caminho. Só a pré-renderização (src/entry-server.jsx) preenche,
// para a página sair com o conteúdo no HTML; no navegador fica vazio e tudo vem da API.
export const DadosIniciaisContext = createContext({});

/**
 * Carrega um recurso da API e oferece recarregar ou trocar o dado local.
 * O dado fica no cache da aba (lib/dados.js): voltar à tela mostra na hora o que ela tinha e
 * confere com a API por trás, sem o esqueleto de carregamento. `versao` muda quando outra parte da
 * tela grava algo que a resposta da gravação não trouxe, e faz conferir de novo.
 */
export function useApi(path, versao = 0) {
  const iniciais = useContext(DadosIniciaisContext);
  const [, redesenhar] = useReducer(n => n + 1, 0);
  const [error, setError] = useState(null);
  const [carregando, setCarregando] = useState(false);

  useEffect(() => (path ? assinar(path, redesenhar) : undefined), [path]);

  const reload = useCallback(async () => {
    if (!path) return null;
    setCarregando(true);
    try {
      const d = await buscar(path);
      setError(null);
      return d;
    } catch (e) {
      setError(e);
      return null;
    } finally {
      setCarregando(false);
    }
  }, [path]);

  // Na primeira vez, com o dado velho ou quando `versao` muda: confere com a API.
  const versaoVista = useRef(versao);
  useEffect(() => {
    if (!path) return;
    const mudou = versaoVista.current !== versao;
    versaoVista.current = versao;
    if (mudou || precisaBuscar(path)) reload();
  }, [path, versao, reload]);

  const setData = useCallback(
    d => {
      if (path) gravar(path, typeof d === 'function' ? d(guardado(path)) : d);
    },
    [path]
  );

  const doCaminho = (path ? guardado(path) : undefined) ?? iniciais[path] ?? null;
  // Quando o caminho muda na mesma tela (busca e filtros de Lançamentos), o dado do caminho
  // anterior fica na tela até o novo chegar, em vez do esqueleto de carregamento.
  const ultimo = useRef(null);
  useEffect(() => {
    if (doCaminho) ultimo.current = doCaminho;
  });
  const data = doCaminho ?? ultimo.current;
  return {
    data,
    // Com o dado deste caminho na tela, uma conferência que falhou não troca a tela pelo erro.
    error: doCaminho ? null : error,
    loading: !doCaminho && (carregando || !error),
    reload,
    setData
  };
}
