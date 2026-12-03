// @vitest-environment node
// Contraste WCAG dos tokens da paleta Brasa (src/css/brasa.css), nos dois temas, lidos do próprio
// CSS: trocar uma cor que derruba um par para baixo de 4,5:1 (texto) ou 3:1 (texto grande, ícone
// e preenchimento) faz o teste falhar.
// O vidro entra no pior caso:
// - card de vidro sobre o fundo vivo (a cor do app com até duas manchas da aurora por baixo, que é
//   o máximo que se cruza no desenho de vidro.css, com o saturate do backdrop-filter e o brilho
//   que segue o ponteiro);
// - barra e folha sobre qualquer coisa que role por baixo (branco, preto, o acento ou o texto);
// - botão de vidro com o acento.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const ler = arquivo => readFileSync(new URL(`../src/css/${arquivo}`, import.meta.url), 'utf8');
const semComentarios = css => css.replace(/\/\*[\s\S]*?\*\//g, '');
const BRASA = semComentarios(ler('brasa.css'));

const declaracoes = corpo =>
  Object.fromEntries(
    corpo
      .split(';')
      .map(linha => linha.trim())
      .filter(linha => linha.startsWith('--'))
      .map(linha => {
        const i = linha.indexOf(':');
        return [linha.slice(0, i).trim(), linha.slice(i + 1).trim()];
      })
  );

const bloco = padrao => {
  const achado = BRASA.match(padrao);
  if (!achado) throw new Error(`Bloco não encontrado em brasa.css: ${padrao}`);
  return declaracoes(achado[1]);
};

const CLARO = bloco(/:root,\s*\[data-theme='papel'\]\s*\{([^}]*)\}/);
const ESCURO_DO_SISTEMA = bloco(
  /@media \(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme='papel'\]\)\s*\{([^}]*)\}/
);
const ESCURO = bloco(/(?:^|\})\s*\[data-theme='tinta'\]\s*\{([^}]*)\}/);
const TEMAS = { papel: CLARO, tinta: { ...CLARO, ...ESCURO } };

// ---------- cor ----------
const resolver = (tokens, valor, profundidade = 0) => {
  if (profundidade > 10) throw new Error(`var() em ciclo: ${valor}`);
  return valor.replace(/var\((--[\w-]+)\)/g, (_, nome) => {
    if (!(nome in tokens)) throw new Error(`Token sem valor: ${nome}`);
    return resolver(tokens, tokens[nome], profundidade + 1);
  });
};

/** [r, g, b, a] com r, g, b de 0 a 1. */
function cor(texto) {
  const t = texto.trim();
  const hex = t.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16) / 255).concat(1);
  const rgb = t.match(/^rgb\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+%?))?\s*\)$/);
  if (rgb) {
    const alfa = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? parseFloat(rgb[4]) / 100 : +rgb[4];
    return [+rgb[1] / 255, +rgb[2] / 255, +rgb[3] / 255, alfa];
  }
  throw new Error(`Cor que o teste não entende: ${texto}`);
}

const token = (tema, nome) => cor(resolver(TEMAS[tema], `var(${nome})`));
const numero = (tema, nome) => parseFloat(resolver(TEMAS[tema], `var(${nome})`));
/** A cor do vidro de um nível (--vidro-rgb com o alfa do nível). */
const vidro = (tema, alfa) => cor(`rgb(${resolver(TEMAS[tema], 'var(--vidro-rgb)')} / ${alfa})`);
const saturacaoDo = (tema, filtro) => {
  const achado = resolver(TEMAS[tema], `var(${filtro})`).match(/saturate\(([\d.]+)%\)/);
  return achado ? +achado[1] / 100 : 1;
};

/** `frente` (com alfa) por cima de `fundo` (opaco). */
const sobre = (frente, fundo) => {
  const a = frente[3];
  return [0, 1, 2].map(i => frente[i] * a + fundo[i] * (1 - a)).concat(1);
};
const linear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const srgb = c => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const luminancia = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
export const contraste = (a, b) => {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (escuro + 0.05);
};

// saturate() do backdrop-filter (matriz da Filter Effects). Os navegadores aplicam em sRGB ou em
// RGB linear: o teste faz as duas contas e fica com a pior.
const prender = x => Math.min(1, Math.max(0, x));
const matriz = ([r, g, b], s) => [
  (0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * b,
  (0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * b,
  (0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * b
];
const saturados = (c, s) => [
  matriz(c, s).map(prender).concat(1),
  matriz(c.slice(0, 3).map(linear), s)
    .map(x => srgb(prender(x)))
    .concat(1)
];

// ---------- fundos do pior caso ----------
const MANCHAS = ['--aur-a', '--aur-b', '--aur-c', '--aur-d'];

/** O fundo vivo com nenhuma, uma ou duas manchas por baixo (na ordem em que são pintadas). */
function fundosVivos(tema) {
  const app = token(tema, '--app');
  const fundos = [app];
  MANCHAS.forEach((a, i) => {
    fundos.push(sobre(token(tema, a), app));
    MANCHAS.slice(i + 1).forEach(b => fundos.push(sobre(token(tema, b), sobre(token(tema, a), app))));
  });
  return fundos;
}

/** Os fundos possíveis de um card de vidro: o vivo saturado, o vidro e o brilho do ponteiro. */
function fundosDoCardDeVidro(tema) {
  const s = saturacaoDo(tema, '--vidro-filtro-card');
  const card = vidro(tema, numero(tema, '--vidro-card-a'));
  const brilho = token(tema, '--brilho-ponto');
  return fundosVivos(tema).flatMap(fundo =>
    saturados(fundo, s).flatMap(atras => {
      const semBrilho = sobre(card, atras);
      return [semBrilho, sobre(brilho, semBrilho)];
    })
  );
}

/** O que pode passar por baixo de uma barra ou folha: branco, preto, o acento e o texto. */
const fundosQuaisquer = tema => [
  [1, 1, 1, 1],
  [0, 0, 0, 1],
  token(tema, '--acento'),
  token(tema, '--t1')
];

function fundosDoVidroPorCima(tema, alfa, filtro) {
  const s = saturacaoDo(tema, filtro);
  const tinta = vidro(tema, alfa);
  return fundosQuaisquer(tema).flatMap(fundo => saturados(fundo, s).map(atras => sobre(tinta, atras)));
}

const pior = (texto, fundos) => Math.min(...fundos.map(fundo => contraste(texto, fundo)));

// ---------- pares ----------
const TEXTO = 4.5;
const GRANDE = 3;

const TEXTOS_DO_CARD = ['--t1', '--t2', '--t3', '--acento-txt', '--ok', '--atn', '--ruim', '--dado'];
const SELOS = [
  ['--ok', '--ok-lavado'],
  ['--atn', '--atn-lavado'],
  ['--ruim', '--ruim-lavado'],
  ['--dado', '--dado-lavado'],
  ['--acento-txt', '--acento-lavado']
];

describe('paleta Brasa', () => {
  it('o tema escuro do sistema é igual ao data-theme="tinta"', () => {
    expect(ESCURO_DO_SISTEMA).toEqual(ESCURO);
  });

  it('o tema escuro redefine todos os tokens do claro (um trecho com data-theme fica completo)', () => {
    expect(Object.keys(ESCURO).sort()).toEqual(Object.keys(CLARO).sort());
  });

  it('os nomes antigos (semantic.css) apontam para tokens que existem', () => {
    const apelidos = semComentarios(ler('semantic.css'));
    const usados = [...apelidos.matchAll(/var\((--[\w-]+)\)/g)].map(m => m[1]);
    const definidos = new Set([...Object.keys(CLARO), ...Object.keys(declaracoes(apelidos))]);
    expect(usados.filter(nome => !definidos.has(nome))).toEqual([]);
  });
});

for (const tema of ['papel', 'tinta']) {
  describe(`contraste no ${tema}`, () => {
    const t = nome => token(tema, nome);
    const medir = (frente, fundo) => +contraste(t(frente), fundo).toFixed(2);

    it('texto sobre as superfícies sólidas', () => {
      const falhas = [];
      for (const fundo of ['--app', '--card', '--afundado', '--campo', '--tecla', '--vidro-solido'])
        for (const texto of ['--t1', '--t2', '--t3']) {
          const c = medir(texto, t(fundo));
          if (c < TEXTO) falhas.push(`${texto} sobre ${fundo}: ${c}`);
        }
      for (const fundo of ['--app', '--card'])
        for (const texto of ['--acento-txt', '--ok', '--atn', '--ruim', '--dado']) {
          const c = medir(texto, t(fundo));
          if (c < TEXTO) falhas.push(`${texto} sobre ${fundo}: ${c}`);
        }
      expect(falhas).toEqual([]);
    });

    it('texto dos botões e dos selos', () => {
      const falhas = [];
      for (const fundo of ['--acento', '--ruim']) {
        const c = medir('--sobre-acento', t(fundo));
        if (c < TEXTO) falhas.push(`--sobre-acento sobre ${fundo}: ${c}`);
      }
      for (const [texto, lavado] of SELOS)
        for (const base of ['--card', '--app']) {
          const c = medir(texto, sobre(t(lavado), t(base)));
          if (c < TEXTO) falhas.push(`${texto} sobre ${lavado} no ${base}: ${c}`);
        }
      expect(falhas).toEqual([]);
    });

    it('ícones, preenchimentos e o acento como cor de destaque (3:1)', () => {
      const falhas = [];
      for (const [frente, fundo] of [
        ['--acento', '--app'],
        ['--acento', '--card'],
        ['--ok-f', '--card'],
        ['--atn-f', '--card'],
        ['--ruim-f', '--card'],
        ['--dado', '--card']
      ]) {
        const c = medir(frente, t(fundo));
        if (c < GRANDE) falhas.push(`${frente} sobre ${fundo}: ${c}`);
      }
      expect(falhas).toEqual([]);
    });

    it('texto sobre o card de vidro, no pior ponto do fundo vivo', () => {
      const fundos = fundosDoCardDeVidro(tema);
      const falhas = [];
      for (const texto of TEXTOS_DO_CARD) {
        const c = +pior(t(texto), fundos).toFixed(2);
        if (c < TEXTO) falhas.push(`${texto}: ${c}`);
      }
      for (const [texto, lavado] of SELOS) {
        const c = +pior(t(texto), fundos.map(f => sobre(t(lavado), f))).toFixed(2);
        if (c < TEXTO) falhas.push(`${texto} no selo ${lavado}: ${c}`);
      }
      expect(falhas).toEqual([]);
    });

    it('texto num campo de vidro dentro do card de vidro', () => {
      const s = saturacaoDo(tema, '--vidro-filtro-campo');
      const campos = fundosDoCardDeVidro(tema).flatMap(card =>
        saturados(card, s).map(atras => sobre(t('--vidro-campo'), atras))
      );
      expect(+pior(t('--t1'), campos).toFixed(2)).toBeGreaterThanOrEqual(TEXTO);
      expect(+pior(t('--t2'), campos).toFixed(2)).toBeGreaterThanOrEqual(TEXTO);
    });

    it('texto sobre a barra e a folha de vidro, com qualquer coisa por baixo', () => {
      const falhas = [];
      for (const [nivel, alfa, filtro] of [
        ['barra', '--vidro-barra-a', '--vidro-filtro-barra'],
        ['folha', '--vidro-folha-a', '--vidro-filtro-folha']
      ]) {
        const fundos = fundosDoVidroPorCima(tema, numero(tema, alfa), filtro);
        // O texto apagado vira --t2 dentro da barra e da folha (vidro.css).
        for (const texto of ['--t1', '--t2']) {
          const c = +pior(t(texto), fundos).toFixed(2);
          if (c < TEXTO) falhas.push(`${texto} na ${nivel}: ${c}`);
        }
      }
      expect(falhas).toEqual([]);
    });

    it('o aviso do plano no menu do app (lavado do acento sobre o vidro da folha)', () => {
      const folha = fundosDoVidroPorCima(tema, numero(tema, '--vidro-folha-a'), '--vidro-filtro-folha');
      const aviso = folha.map(f => sobre(t('--acento-lavado'), f));
      expect(+pior(t('--acento-txt'), aviso).toFixed(2)).toBeGreaterThanOrEqual(TEXTO);
      expect(+pior(t('--t2'), aviso).toFixed(2)).toBeGreaterThanOrEqual(TEXTO);
    });

    it('texto do botão de vidro com o acento, com qualquer coisa por baixo', () => {
      const acento = t('--acento');
      const alfa = numero(tema, '--vidro-acento-a');
      const fundos = fundosQuaisquer(tema).map(f => sobre([...acento.slice(0, 3), alfa], f));
      expect(+pior(t('--sobre-acento'), fundos).toFixed(2)).toBeGreaterThanOrEqual(TEXTO);
    });
  });
}

describe('o vidro troca o texto apagado por --t2 na barra e na folha', () => {
  /** Os seletores das regras de `css` que trocam --text-muted por --t2. */
  const comT2 = css =>
    [...semComentarios(css).matchAll(/([^{}]*)\{[^}]*--text-muted:\s*var\(--t2\)/g)]
      .map(m => m[1])
      .join(',');

  it('vidro.css redefine --text-muted nos níveis que ficam por cima', () => {
    const seletores = comT2(ler('vidro.css'));
    expect(seletores).toContain('.vera-vidro--barra');
    expect(seletores).toContain('.vera-vidro--folha');
  });

  it('a barra do topo e o menu do app também', () => {
    expect(comT2(ler('grid.css'))).toContain('.vera-shell__top');
    expect(comT2(ler('../components/app/css/app-shell.css'))).toContain('.app-aside');
  });
});
