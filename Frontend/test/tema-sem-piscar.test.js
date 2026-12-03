import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { act, render } from '@testing-library/react';
import { COR_DO_TEMA, UiProvider, useUi } from '../src/context/UiContext.jsx';

const ler = caminho => readFileSync(join(process.cwd(), caminho), 'utf8');
const html = ler('index.html');
// O único <script> sem atributos do index.html: o que escolhe o tema antes da primeira pintura.
const codigo = html.match(/<script>([\s\S]*?)<\/script>/)[1];

/** Página zerada, com a meta theme-color do index.html, e roda o trecho do <head>. */
function abrirPagina(guardado = {}) {
  const raiz = document.documentElement;
  raiz.removeAttribute('data-theme');
  raiz.className = '';
  document.head.innerHTML = '<meta name="theme-color" content="#0B0C0F">';
  for (const [chave, valor] of Object.entries(guardado)) localStorage.setItem(chave, valor);
  new Function(codigo)();
  return {
    tema: raiz.getAttribute('data-theme'),
    semVidro: raiz.classList.contains('sem-vidro'),
    cor: document.querySelector('meta[name="theme-color"]').getAttribute('content')
  };
}

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.className = '';
  document.head.innerHTML = '';
});

describe('tema sem piscar (trecho do <head> do index.html)', () => {
  it('roda no <head>, antes do CSS e do app, e o <html> sai sem tema fixo', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    expect(head).toContain(codigo);
    expect(head.indexOf('name="theme-color"')).toBeLessThan(head.indexOf(codigo));
    expect(html).toMatch(/<html lang="pt-BR">/);
  });

  it('sem escolha guardada, fica a tinta, como sempre foi', () => {
    expect(abrirPagina()).toEqual({ tema: 'tinta', semVidro: false, cor: COR_DO_TEMA.tinta });
  });

  it('aplica o papel e o "Reduzir transparência" guardados', () => {
    expect(abrirPagina({ 'vera.tema': 'papel', 'vera.semVidro': '1' })).toEqual({
      tema: 'papel',
      semVidro: true,
      cor: COR_DO_TEMA.papel
    });
  });

  it('valor estranho no storage vira tinta', () => {
    expect(abrirPagina({ 'vera.tema': 'neon', 'vera.semVidro': '0' })).toMatchObject({
      tema: 'tinta',
      semVidro: false
    });
  });

  it('sem storage (navegação privada bloqueada), não quebra e fica a tinta', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    expect(abrirPagina()).toMatchObject({ tema: 'tinta', semVidro: false });
  });

  it('as cores da barra do navegador são o fundo do app em cada tema (css/brasa.css)', () => {
    const brasa = ler('src/css/brasa.css');
    const fundo = seletor =>
      brasa.match(new RegExp(`${seletor}\\s*\\{[^}]*?--app:(#[0-9A-Fa-f]{6})`))[1];
    expect(fundo("\\[data-theme='papel'\\]")).toBe(COR_DO_TEMA.papel);
    expect(fundo("(?:^|\\})\\s*\\[data-theme='tinta'\\]")).toBe(COR_DO_TEMA.tinta);
    expect(codigo).toContain(COR_DO_TEMA.papel);
    expect(codigo).toContain(COR_DO_TEMA.tinta);
  });
});

describe('UiProvider', () => {
  function montar() {
    let ui;
    const Espiao = () => {
      ui = useUi();
      return null;
    };
    render(createElement(UiProvider, null, createElement(Espiao)));
    return () => ui;
  }

  it('"Reduzir transparência" põe e tira a classe sem-vidro do <html> e fica guardado', () => {
    const ui = montar();
    expect(document.documentElement.classList.contains('sem-vidro')).toBe(false);
    act(() => ui().setSemVidro(true));
    expect(document.documentElement.classList.contains('sem-vidro')).toBe(true);
    expect(localStorage.getItem('vera.semVidro')).toBe('1');
    act(() => ui().setSemVidro(false));
    expect(document.documentElement.classList.contains('sem-vidro')).toBe(false);
    expect(localStorage.getItem('vera.semVidro')).toBe('0');
  });

  it('lê o que o <head> leu: papel e sem-vidro guardados continuam depois de o app abrir', () => {
    localStorage.setItem('vera.tema', 'papel');
    localStorage.setItem('vera.semVidro', '1');
    const ui = montar();
    expect(ui()).toMatchObject({ theme: 'papel', semVidro: true });
    expect(document.documentElement.dataset.theme).toBe('papel');
    expect(document.documentElement.classList.contains('sem-vidro')).toBe(true);
  });
});
