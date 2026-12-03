import { useEffect, useRef } from 'react';

const CARDS = '.vera-card:not(.vera-card--flat), .vera-vidro--card';

/**
 * Fundo vivo (aurora) atrás do app: quatro manchas desfocadas que andam devagar (css/vidro.css).
 * Vai como primeiro filho do elemento com a classe vera-vivo; com "reduzir movimento" no
 * sistema, as manchas ficam paradas. Também acende o brilho dos cards de vidro onde o ponteiro
 * passa (--mx e --my no card), só com mouse ou caneta: no toque não há o que seguir.
 */
export function FundoVivo() {
  const ref = useRef(null);

  useEffect(() => {
    const raiz = ref.current?.parentElement;
    if (!raiz) return undefined;
    let aceso = null;
    let quadro = 0;
    let ultimo = null;

    const apagar = () => {
      aceso?.style.removeProperty('--mx');
      aceso?.style.removeProperty('--my');
      aceso = null;
    };
    const desenhar = () => {
      quadro = 0;
      const evento = ultimo;
      const card = evento.target instanceof Element ? evento.target.closest(CARDS) : null;
      if (card !== aceso) apagar();
      if (!card || !raiz.contains(card)) return;
      const caixa = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${Math.round(evento.clientX - caixa.left)}px`);
      card.style.setProperty('--my', `${Math.round(evento.clientY - caixa.top)}px`);
      aceso = card;
    };
    const mover = evento => {
      if (evento.pointerType === 'touch') return;
      ultimo = evento;
      if (!quadro) quadro = requestAnimationFrame(desenhar);
    };
    const sair = () => {
      cancelAnimationFrame(quadro);
      quadro = 0;
      apagar();
    };

    raiz.addEventListener('pointermove', mover, { passive: true });
    raiz.addEventListener('pointerleave', sair);
    return () => {
      raiz.removeEventListener('pointermove', mover);
      raiz.removeEventListener('pointerleave', sair);
      sair();
    };
  }, []);

  return (
    <div ref={ref} className="vera-aurora" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}
