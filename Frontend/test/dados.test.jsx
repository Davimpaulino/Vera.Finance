import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { api } from '../src/services/api.js';
import {
  alterar,
  buscar,
  envelhecer,
  esquecerTudo,
  gravar,
  guardado,
  preCarregar,
  precisaBuscar
} from '../src/lib/dados.js';
import { useApi } from '../src/hooks/useApi.js';

afterEach(() => {
  esquecerTudo();
  vi.useRealTimers();
});

/** Promessa que o teste resolve quando quiser (a resposta da API "chega"). */
function adiada() {
  let resolver;
  const promessa = new Promise(r => (resolver = r));
  return { promessa, resolver };
}

describe('cache das respostas GET (lib/dados.js)', () => {
  it('dois pedidos do mesmo caminho ao mesmo tempo viram um só', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ livre: 10 });
    const [a, b] = await Promise.all([buscar('/dashboard'), buscar('/dashboard')]);
    expect(get).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ livre: 10 });
    expect(b).toBe(a);
    expect(guardado('/dashboard')).toEqual({ livre: 10 });
    expect(precisaBuscar('/dashboard')).toBe(false);
  });

  it('pré-carregar só pede o que está velho, e o erro não aparece', async () => {
    const get = vi.spyOn(api, 'get').mockRejectedValueOnce(new Error('sem rede'));
    preCarregar('/metas');
    await Promise.resolve();
    expect(get).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(precisaBuscar('/metas')).toBe(true));
    gravar('/metas', { metas: [] });
    preCarregar('/metas');
    expect(get).toHaveBeenCalledTimes(1);
    envelhecer(caminho => caminho === '/metas');
    expect(precisaBuscar('/metas')).toBe(true);
  });

  it('a resposta de uma busca antiga não passa por cima de uma troca local', async () => {
    const resposta = adiada();
    vi.spyOn(api, 'get').mockReturnValue(resposta.promessa);
    const busca = buscar('/dashboard');
    gravar('/dashboard', { livre: 50, de: 'gravação' });
    resposta.resolver({ livre: 99, de: 'busca de antes' });
    expect(await busca).toEqual({ livre: 50, de: 'gravação' });
    expect(guardado('/dashboard').de).toBe('gravação');
  });

  it('a troca otimista volta com o desfazer, se ninguém trocou de novo', () => {
    gravar('/lista', { itens: [{ id: 'a', qtd: 1 }] });
    const desfazer = alterar('/lista', lista => ({ itens: [{ ...lista.itens[0], qtd: 2 }] }));
    expect(guardado('/lista').itens[0].qtd).toBe(2);
    desfazer();
    expect(guardado('/lista').itens[0].qtd).toBe(1);

    const desfazerDeNovo = alterar('/lista', () => ({ itens: [] }));
    gravar('/lista', { itens: [{ id: 'b', qtd: 3 }] });
    desfazerDeNovo();
    expect(guardado('/lista').itens[0].id).toBe('b');
    // Sem dado guardado, a troca não acontece.
    expect(() => alterar('/nada', () => ({}))()).not.toThrow();
    expect(guardado('/nada')).toBeUndefined();
  });
});

function Tela({ caminho }) {
  const { data, error } = useApi(caminho);
  if (error) return <p>erro: {error.message}</p>;
  if (!data) return <p>carregando</p>;
  return <p>livre: {data.livre}</p>;
}

describe('useApi com o cache', () => {
  it('a tela que volta mostra na hora o que tinha e confere por trás', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ livre: 10 });
    const { unmount } = render(<Tela caminho="/dashboard" />);
    expect(screen.getByText('carregando')).toBeInTheDocument();
    await screen.findByText('livre: 10');
    unmount();

    // Dado ainda novo: aparece na hora e não pede de novo.
    render(<Tela caminho="/dashboard" />);
    expect(screen.getByText('livre: 10')).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('dado velho aparece e é trocado quando a API responde; uma gravação aparece em quem mostra', async () => {
    gravar('/dashboard', { livre: 10 });
    envelhecer();
    const resposta = adiada();
    vi.spyOn(api, 'get').mockReturnValue(resposta.promessa);
    render(<Tela caminho="/dashboard" />);
    expect(screen.getByText('livre: 10')).toBeInTheDocument();
    await act(async () => resposta.resolver({ livre: 7 }));
    expect(screen.getByText('livre: 7')).toBeInTheDocument();
    act(() => gravar('/dashboard', { livre: 3 }));
    expect(screen.getByText('livre: 3')).toBeInTheDocument();
  });

  it('trocar o caminho na mesma tela (filtro) deixa o dado anterior até o novo chegar', async () => {
    gravar('/lancamentos?q=', { livre: 1 });
    const resposta = adiada();
    vi.spyOn(api, 'get').mockReturnValue(resposta.promessa);
    const { rerender } = render(<Tela caminho="/lancamentos?q=" />);
    expect(screen.getByText('livre: 1')).toBeInTheDocument();
    rerender(<Tela caminho="/lancamentos?q=pao" />);
    expect(screen.getByText('livre: 1')).toBeInTheDocument();
    await act(async () => resposta.resolver({ livre: 2 }));
    expect(screen.getByText('livre: 2')).toBeInTheDocument();
  });

  it('com o dado na tela, uma conferência que falha não troca a tela pelo erro', async () => {
    gravar('/dashboard', { livre: 10 });
    envelhecer();
    vi.spyOn(api, 'get').mockRejectedValue(new Error('sem rede'));
    render(<Tela caminho="/dashboard" />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.getByText('livre: 10')).toBeInTheDocument();
    esquecerTudo();
    render(<Tela caminho="/metas" />);
    await screen.findByText('erro: sem rede');
  });
});
