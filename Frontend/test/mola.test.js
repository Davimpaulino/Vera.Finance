import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CURVA_DE_RESERVA,
  MOLAS,
  Mola,
  anim,
  curvaCss,
  duracaoDa,
  filtroNeutro,
  mola,
  simular
} from '../src/lib/mola.js';

/** Liga ou desliga o "reduzir movimento" do sistema (o jsdom não tem matchMedia). */
const movimentoReduzido = ligado => {
  window.matchMedia = consulta => ({
    matches: ligado && consulta.includes('prefers-reduced-motion'),
    media: consulta,
    addEventListener() {},
    removeEventListener() {}
  });
};

const comLinear = suporta => {
  globalThis.CSS = { supports: vi.fn(() => suporta) };
};

afterEach(() => {
  delete globalThis.CSS;
  delete window.matchMedia;
});

describe('mola()', () => {
  it('toda mola padrão termina em 1 e para entre 150 ms e 2 s', () => {
    for (const [nome, [k, c]] of Object.entries(MOLAS)) {
      const { pontos, duracao } = simular(k, c);
      expect(pontos[0], nome).toBe(0);
      expect(pontos.at(-1), nome).toBe(1);
      expect(duracao, nome).toBeGreaterThanOrEqual(150);
      expect(duracao, nome).toBeLessThanOrEqual(2000);
    }
  });

  it('a mola viva passa do alvo e volta; a suave chega sem passar', () => {
    expect(Math.max(...simular(...MOLAS.viva).pontos)).toBeGreaterThan(1.05);
    expect(Math.max(...simular(...MOLAS.suave).pontos)).toBeLessThanOrEqual(1.001);
  });

  it('vira uma curva linear() quando o navegador entende', () => {
    comLinear(true);
    const { easing, duration } = mola(...MOLAS.padrao);
    expect(easing).toMatch(/^linear\(0, [\d., ]+, 1\)$/);
    expect(duration).toBe(simular(...MOLAS.padrao).duracao);
  });

  it('sem linear(), usa a cubic-bezier de reserva e no máximo 700 ms', () => {
    comLinear(false);
    const { easing, duration } = mola(...MOLAS.lenta);
    expect(easing).toBe(CURVA_DE_RESERVA);
    expect(duration).toBeLessThanOrEqual(700);
  });

  it('as molas do CSS (motion.css) são as mesmas do JavaScript', () => {
    const css = readFileSync(join(process.cwd(), 'src/css/motion.css'), 'utf8');
    expect(css).toContain(`--mola:${curvaCss('padrao')}`);
    expect(css).toContain(`--mola-viva:${curvaCss('viva')}`);
    expect(css).toContain(`--mola-suave:${curvaCss('suave')}`);
    expect(css).toContain(`--dur-mola:${simular(...MOLAS.padrao).duracao}ms`);
    // E a curva de reserva para quem não tem linear().
    expect(css).toMatch(/--mola:cubic-bezier\(/);
  });
});

describe('reduzir movimento', () => {
  it('a duração vai a zero', () => {
    movimentoReduzido(false);
    expect(duracaoDa('viva')).toBeGreaterThan(0);
    movimentoReduzido(true);
    expect(duracaoDa('viva')).toBe(0);
  });

  it('anim() anima com duração e atraso zero', () => {
    movimentoReduzido(true);
    const el = { animate: vi.fn(() => ({ finished: new Promise(() => {}) })), style: {} };
    anim(el, [{ opacity: 0 }, { opacity: 1 }], 'viva', { delay: 300 });
    expect(el.animate.mock.calls[0][1]).toMatchObject({ duration: 0, delay: 0, fill: 'both' });
  });

  it('a Mola interativa pula direto para o alvo', () => {
    movimentoReduzido(true);
    const aoMudar = vi.fn();
    const aoParar = vi.fn();
    const agendar = vi.fn();
    new Mola({ x: 0, aoMudar, aoParar, agendar }).para(100);
    expect(aoMudar).toHaveBeenLastCalledWith(100, 0);
    expect(aoParar).toHaveBeenCalledOnce();
    expect(agendar).not.toHaveBeenCalled();
  });
});

describe('anim()', () => {
  it('usa a mola pedida e grava o estado final no elemento', async () => {
    movimentoReduzido(false);
    comLinear(true);
    let terminar;
    const animacao = {
      finished: new Promise(resolver => (terminar = resolver)),
      commitStyles: vi.fn(),
      cancel: vi.fn()
    };
    const el = { animate: vi.fn(() => animacao), style: { filter: 'blur(0px)' } };
    anim(el, [{ filter: 'blur(6px)' }, { filter: 'blur(0px)' }], 'viva');
    expect(el.animate.mock.calls[0][1]).toMatchObject({
      duration: simular(...MOLAS.viva).duracao,
      easing: curvaCss('viva')
    });
    terminar();
    await animacao.finished;
    await Promise.resolve();
    expect(animacao.commitStyles).toHaveBeenCalled();
    expect(animacao.cancel).toHaveBeenCalled();
    // O blur(0px) que sobrou sai: ele cortaria o vidro (backdrop-filter) dos filhos.
    expect(el.style.filter).toBe('');
  });

  it('aceita [k, c] e não quebra sem elemento', async () => {
    movimentoReduzido(false);
    const el = { animate: vi.fn(() => ({ finished: new Promise(() => {}) })), style: {} };
    anim(el, [{ opacity: 0 }, { opacity: 1 }], [200, 20], { commit: false });
    expect(el.animate).toHaveBeenCalledOnce();
    await expect(anim(null, []).finished).resolves.toBeUndefined();
  });

  it('reconhece os filtros que não mudam nada', () => {
    for (const neutro of ['', 'none', 'blur(0px)', 'blur(0)', 'brightness(1)', 'blur(0px) brightness(1)'])
      expect(filtroNeutro(neutro), neutro).toBe(true);
    for (const ativo of ['blur(2px)', 'brightness(1.1)', 'blur(0px) saturate(150%)', 'url(#x)'])
      expect(filtroNeutro(ativo), ativo).toBe(false);
  });
});

describe('Mola interativa', () => {
  /** Relógio falso: cada quadro anda 16 ms. */
  function relogio() {
    let agora = 0;
    let fila = [];
    return {
      agora: () => agora,
      agendar: fn => {
        fila.push(fn);
        return fila.length;
      },
      cancelar: () => {
        fila = [];
      },
      rodar(quadros) {
        for (let i = 0; i < quadros && fila.length; i++) {
          const atual = fila;
          fila = [];
          agora += 16;
          atual.forEach(fn => fn(agora));
        }
        return fila.length;
      }
    };
  }

  it('chega ao alvo e avisa no fim, levando em conta a velocidade do gesto', () => {
    movimentoReduzido(false);
    const r = relogio();
    const posicoes = [];
    const aoParar = vi.fn();
    const m = new Mola({ ...r, k: 340, c: 34, x: 0, aoMudar: x => posicoes.push(x), aoParar });
    m.para(300, 2000);
    expect(r.rodar(400)).toBe(0);
    expect(aoParar).toHaveBeenCalledOnce();
    expect(posicoes.at(-1)).toBe(300);
    expect(m.v).toBe(0);
  });

  it('parar() interrompe no meio', () => {
    movimentoReduzido(false);
    const r = relogio();
    const aoParar = vi.fn();
    const m = new Mola({ ...r, x: 0, aoParar });
    m.para(100);
    r.rodar(3);
    m.parar();
    expect(r.rodar(100)).toBe(0);
    expect(aoParar).not.toHaveBeenCalled();
    expect(m.x).toBeGreaterThan(0);
    expect(m.x).toBeLessThan(100);
  });
});
