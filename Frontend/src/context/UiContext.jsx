import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { Icon } from '../components/ds/index.js';

const UiContext = createContext(null);
// As mesmas chaves e cores que o trecho do <head> do index.html lê antes da primeira pintura.
const KEY = 'vera.tema';
const KEY_SEM_VIDRO = 'vera.semVidro';
export const COR_DO_TEMA = { tinta: '#0B0C0F', papel: '#FAF7F2' };

const ler = chave => {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
};
const gravar = (chave, valor) => {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    /* sem storage */
  }
};
const lerTema = () => (ler(KEY) === 'papel' ? 'papel' : 'tinta');

/** Superfície (tinta/papel), reduzir transparência, esconder valores e avisos rápidos. */
export function UiProvider({ children }) {
  const [theme, setThemeState] = useState(lerTema);
  const [semVidro, setSemVidroState] = useState(() => ler(KEY_SEM_VIDRO) === '1');
  const [ocultar, setOcultar] = useState(false);
  const [toastMsg, setToastMsg] = useState(null);
  const timer = useRef(null);

  const setTheme = useCallback(t => {
    setThemeState(t);
    gravar(KEY, t);
  }, []);

  // "Reduzir transparência" fica só neste aparelho: é uma escolha de tela, como a superfície.
  const setSemVidro = useCallback(ligado => {
    setSemVidroState(Boolean(ligado));
    gravar(KEY_SEM_VIDRO, ligado ? '1' : '0');
  }, []);

  // A superfície fica no <html>: os tokens de cor (css/brasa.css) trocam com o fundo da página.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', COR_DO_TEMA[theme] || COR_DO_TEMA.tinta);
  }, [theme]);

  // Com a classe sem-vidro no <html>, todo vidro vira superfície sólida (css/vidro.css).
  useEffect(() => {
    document.documentElement.classList.toggle('sem-vidro', semVidro);
  }, [semVidro]);

  const toast = useCallback((texto, tone = 'neutral') => {
    clearTimeout(timer.current);
    setToastMsg({ texto, tone });
    timer.current = setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const value = useMemo(
    () => ({ theme, setTheme, semVidro, setSemVidro, ocultar, setOcultar, toast }),
    [theme, setTheme, semVidro, setSemVidro, ocultar, toast]
  );

  return (
    <UiContext.Provider value={value}>
      <div className="vera-root">
        {children}
        {toastMsg ? (
          <div
            className={toastMsg.tone === 'danger' ? 'vera-toast vera-toast--danger' : 'vera-toast'}
            role="status"
          >
            <Icon name={toastMsg.tone === 'danger' ? 'circle-alert' : 'circle-check'} size={16} />
            {toastMsg.texto}
          </div>
        ) : null}
      </div>
    </UiContext.Provider>
  );
}

export const useUi = () => useContext(UiContext);
