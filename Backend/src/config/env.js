import { randomBytes } from 'node:crypto';

process.env.TZ = process.env.TZ || 'America/Sao_Paulo';

// Segredo que assina o token do login próprio. Sem ele configurado, qualquer pessoa que lesse o
// código poderia forjar um token de qualquer conta. Por isso, na falta do segredo, sorteia um a cada
// início (as sessões do login próprio caem quando o servidor reinicia).
// O aviso no log sai quando a API sobe (server.js, com avisoDoSegredoDeLogin), e não aqui: os
// scripts locais (npm run cobertura:cidades e outros) também carregam este arquivo, não assinam
// sessão nenhuma e não precisam do segredo.
const SEGREDO_FRACO = new Set(['', 'troque-este-segredo']);
const segredoDefinido = process.env.SEGREDO_LOGIN || '';
const segredoFraco = SEGREDO_FRACO.has(segredoDefinido) || segredoDefinido.length < 32;

/** Texto do aviso quando falta SEGREDO_LOGIN (ou é curto), ou null. NODE_ENV=test não avisa. */
export function avisoDoSegredoDeLogin() {
  if (!segredoFraco || process.env.NODE_ENV === 'test') return null;
  return (
    '[segurança] SEGREDO_LOGIN ausente ou curto (mínimo 32 caracteres). Usando um segredo aleatório: ' +
    'as sessões do login por senha caem a cada reinício. Configure SEGREDO_LOGIN no Render.'
  );
}

export const configuracao = {
  porta: Number(process.env.PORT) || 4000,
  origensPermitidas: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map(origem => origem.trim()),
  banco: {
    url: (
      process.env.FIREBASE_URL_BANCO ?? 'https://verafinance-d43d6-default-rtdb.firebaseio.com'
    ).replace(/\/+$/, ''),
    segredo: process.env.FIREBASE_SEGREDO_BANCO || '',
    forcarMemoria: process.env.BANCO === 'memoria'
  },
  // Com DATABASE_URL os dados vão para o PostgreSQL; o login continua como está (Firebase Auth
  // com conta de serviço, ou login próprio).
  postgres: {
    url: process.env.DATABASE_URL || '',
    ssl: process.env.PGSSL || ''
  },
  contaDeServico: {
    arquivo: process.env.GOOGLE_APPLICATION_CREDENTIALS || '',
    idProjeto: process.env.FIREBASE_PROJECT_ID || '',
    emailCliente: process.env.FIREBASE_CLIENT_EMAIL || '',
    chavePrivada: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n')
  },
  segredoLogin: segredoFraco ? randomBytes(48).toString('base64url') : segredoDefinido,
  idProjetoFirebase: process.env.FIREBASE_PROJECT_ID || 'verafinance-d43d6'
};

export const temContaDeServico = Boolean(
  configuracao.contaDeServico.arquivo ||
    (configuracao.contaDeServico.idProjeto &&
      configuracao.contaDeServico.emailCliente &&
      configuracao.contaDeServico.chavePrivada)
);
