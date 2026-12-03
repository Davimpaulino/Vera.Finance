// Molas físicas para as animações (as do protótipo aprovado). Em vez de uma curva pronta, a mola é
// simulada (rigidez k, amortecimento c) e vira uma curva linear() do CSS, com a duração que ela
// leva para parar. Com "reduzir movimento" ligado no sistema, nada anda: tudo vai direto ao fim.
// - mola(k, c): { easing, duration } para a Web Animations API (ou para uma transition);
// - MOLAS: as molas padrão por nome;
// - anim(el, quadros, tipo): anima com a mola e grava o estado final no elemento;
// - Mola: mola interativa, que parte da velocidade do dedo (arrastar uma folha, por exemplo).
// As molas do CSS (--mola, --mola-viva, --mola-suave em css/motion.css) saem de curvaCss() e o
// teste test/mola.test.js confere que continuam iguais.

/** Rigidez e amortecimento de cada mola padrão (massa 1). */
export const MOLAS = {
  rapida: [520, 42],
  padrao: [300, 30],
  viva: [400, 21],
  suave: [170, 26],
  lenta: [80, 18],
  folha: [340, 34]
};

/** Curva de reserva para navegador sem linear(): a cubic-bezier mais parecida com uma mola. */
export const CURVA_DE_RESERVA = 'cubic-bezier(0.2, 0.9, 0.3, 1)';
// Sem linear(), a curva de reserva não tem o "assentar" da mola: mais que isso fica arrastado.
const DURACAO_MAXIMA_DA_RESERVA = 700;

const PASSO = 1 / 1000;
const LIMITE = 3;
const simulacoes = new Map();

/**
 * Simula a mola saindo de 1 até parar em 0 e devolve o progresso (0 → 1) em pontos igualmente
 * espaçados no tempo e a duração em milissegundos.
 */
export function simular(k, c, m = 1) {
  const chave = `${k}|${c}|${m}`;
  if (simulacoes.has(chave)) return simulacoes.get(chave);
  let x = 1;
  let v = 0;
  let t = 0;
  while (t < LIMITE) {
    v += ((-k * x - c * v) / m) * PASSO;
    x += v * PASSO;
    t += PASSO;
    if (Math.abs(x) < 0.0006 && Math.abs(v) < 0.008) break;
  }
  const duracao = t;
  const quantos = Math.min(90, Math.max(24, Math.round(duracao * 70)));
  const pontos = [];
  x = 1;
  v = 0;
  t = 0;
  for (let i = 0; i <= quantos; i++) {
    const alvo = (duracao * i) / quantos;
    while (t < alvo) {
      v += ((-k * x - c * v) / m) * PASSO;
      x += v * PASSO;
      t += PASSO;
    }
    pontos.push(+(1 - x).toFixed(4));
  }
  pontos[pontos.length - 1] = 1;
  const resultado = { pontos, duracao: Math.round(duracao * 1000) };
  simulacoes.set(chave, resultado);
  return resultado;
}

/** O navegador entende a função linear() nas animações? */
export function temLinear() {
  try {
    return typeof CSS !== 'undefined' && CSS.supports('animation-timing-function', 'linear(0, 1)');
  } catch {
    return false;
  }
}

/** A pessoa pediu ao sistema para reduzir o movimento? */
export function reduzirMovimento() {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

const parametros = tipo => (Array.isArray(tipo) ? tipo : MOLAS[tipo] || MOLAS.padrao);

/** A curva linear() de uma mola, para o CSS. */
export function curvaCss(tipo) {
  const [k, c] = parametros(tipo);
  return `linear(${simular(k, c).pontos.join(', ')})`;
}

/** Easing e duração (ms) de uma mola, prontos para element.animate() ou uma transition. */
export function mola(k, c, m = 1) {
  const { pontos, duracao } = simular(k, c, m);
  if (temLinear()) return { easing: `linear(${pontos.join(', ')})`, duration: duracao };
  return { easing: CURVA_DE_RESERVA, duration: Math.min(DURACAO_MAXIMA_DA_RESERVA, duracao) };
}

/** Duração de uma mola em ms (0 com "reduzir movimento"). */
export function duracaoDa(tipo = 'padrao') {
  if (reduzirMovimento()) return 0;
  const [k, c] = parametros(tipo);
  return mola(k, c).duration;
}

const NEUTROS = [
  /^blur\(0(px)?\)$/,
  /^(brightness|saturate|contrast|opacity)\(1(00%)?\)$/,
  /^(grayscale|sepia|invert)\(0%?\)$/,
  /^hue-rotate\(0(deg)?\)$/
];

/** O filtro não muda nada na tela ("none", "blur(0px)", "brightness(1)"...)? */
export function filtroNeutro(filtro) {
  const texto = String(filtro || '').trim();
  if (!texto || texto === 'none') return true;
  const funcoes = texto.match(/[a-z-]+\([^)]*\)/g) || [];
  return (
    funcoes.join(' ').replace(/\s+/g, '') === texto.replace(/\s+/g, '') &&
    funcoes.every(funcao => NEUTROS.some(padrao => padrao.test(funcao.replace(/\s+/g, ''))))
  );
}

const PARADA = { finished: Promise.resolve(), cancel() {}, commitStyles() {} };

/**
 * Anima `el` com uma mola (nome de MOLAS ou [k, c]) pela Web Animations API. No fim, o estado
 * final fica gravado no estilo do elemento (commitStyles) e a animação sai, para não acumular.
 * Um filtro neutro que sobrou (blur(0px), por exemplo) é apagado: mesmo sem efeito visível, ele
 * faz o elemento deixar de mostrar o que está atrás para o vidro dos filhos (backdrop-filter).
 * `extra` aceita as opções do animate (delay, por exemplo) e `commit: false` para não gravar.
 */
export function anim(el, quadros, tipo = 'padrao', extra = {}) {
  if (!el || typeof el.animate !== 'function') return PARADA;
  const { commit = true, ...opcoes } = extra;
  const [k, c] = parametros(tipo);
  const { easing, duration } = mola(k, c);
  const parado = reduzirMovimento();
  const animacao = el.animate(quadros, {
    duration,
    easing,
    fill: 'both',
    ...opcoes,
    ...(parado ? { duration: 0, delay: 0 } : {})
  });
  if (commit)
    animacao.finished
      .then(() => {
        try {
          animacao.commitStyles();
          animacao.cancel();
          if (el.style && filtroNeutro(el.style.filter) && el.style.filter) el.style.filter = '';
        } catch {
          /* o elemento saiu da página antes do fim */
        }
      })
      .catch(() => {
        /* animação cancelada */
      });
  return animacao;
}

const agendarPadrao = fn =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(() => fn(Date.now()), 16);
const cancelarPadrao = id =>
  typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id);
const agoraPadrao = () =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

/**
 * Mola interativa: segue um alvo partindo da posição e da velocidade atuais, como uma folha
 * solta no meio do arraste. `aoMudar(x, v)` recebe cada quadro; `aoParar()`, o fim.
 * `agendar`, `cancelar` e `agora` trocam o relógio (o teste usa um relógio falso).
 */
export class Mola {
  constructor({
    k = 300,
    c = 30,
    x = 0,
    aoMudar = () => {},
    aoParar,
    agendar = agendarPadrao,
    cancelar = cancelarPadrao,
    agora = agoraPadrao
  } = {}) {
    Object.assign(this, { k, c, x, v: 0, alvo: x, aoMudar, aoParar, agendar, cancelar, agora });
    this.quadro = 0;
  }

  /** Vai até `alvo`; `v` é a velocidade inicial (unidades por segundo), como a do dedo. */
  para(alvo, v) {
    this.alvo = alvo;
    if (v !== undefined) this.v = v;
    if (reduzirMovimento()) {
      this.set(alvo);
      this.aoParar?.();
      return;
    }
    if (this.quadro) return;
    let ultimo = this.agora();
    const passo = momento => {
      const dt = Math.min(0.034, Math.max(0, (momento - ultimo) / 1000));
      ultimo = momento;
      const partes = Math.max(1, Math.ceil(dt / 0.004));
      const h = dt / partes;
      for (let i = 0; i < partes; i++) {
        const a = -this.k * (this.x - this.alvo) - this.c * this.v;
        this.v += a * h;
        this.x += this.v * h;
      }
      if (Math.abs(this.x - this.alvo) < 0.06 && Math.abs(this.v) < 0.6) {
        this.x = this.alvo;
        this.v = 0;
        this.quadro = 0;
        this.aoMudar(this.x, 0);
        this.aoParar?.();
        return;
      }
      this.aoMudar(this.x, this.v);
      this.quadro = this.agendar(passo);
    };
    this.quadro = this.agendar(passo);
  }

  /** Pula direto para `x`, sem animar. */
  set(x) {
    this.parar();
    this.x = this.alvo = x;
    this.v = 0;
    this.aoMudar(x, 0);
  }

  /** Para onde estiver. */
  parar() {
    if (this.quadro) this.cancelar(this.quadro);
    this.quadro = 0;
  }
}
