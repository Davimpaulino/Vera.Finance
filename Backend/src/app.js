import { configuracao } from './config/env.js';
import { comCacheDoPedido } from './config/cacheDoPedido.js';
import router from './routes/index.js';
import { HttpError, readJsonBody, sendJson, sendText } from './utils/http.js';

function cors(req, res) {
  const origin = req.headers.origin;
  if (
    origin &&
    (configuracao.origensPermitidas.includes('*') ||
      configuracao.origensPermitidas.includes(origin))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    // Prefer: return=representation pede o estado novo na resposta de quem apaga (RFC 7240).
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Prefer');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}

/**
 * Handler de node:http. Cada rota é uma cadeia de funções (ctx) => resultado.
 * O resultado pode ser: dado (200 JSON), { status, body }, ou { raw, contentType, headers }.
 */
// Cabeçalhos de segurança da API: nada de cache de dados pessoais, sem farejar tipo, sem iframe.
function seguranca(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
}

export async function handle(req, res) {
  seguranca(res);
  cors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url, 'http://localhost');
  try {
    const { route, params, pathMatched } = router.match(req.method, url.pathname);
    if (!route)
      throw new HttpError(
        pathMatched ? 405 : 404,
        pathMatched ? 'Método não permitido.' : 'Rota não encontrada.'
      );

    const ctx = { req, res, params, query: url.searchParams, body: {}, user: null };
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) ctx.body = await readJsonBody(req);

    // Cada pedido tem o seu cache de leituras (config/cacheDoPedido.js): o perfil lido no aceite
    // dos termos serve o contexto, e o resumo do ciclo não lê os lançamentos de novo.
    const result = await comCacheDoPedido(async () => {
      let resultado;
      for (const fn of route.handlers) resultado = await fn(ctx);
      return resultado;
    });

    if (result && result.raw !== undefined)
      return sendText(res, 200, result.raw, result.contentType, result.headers);
    if (
      result &&
      typeof result.status === 'number' &&
      Object.keys(result).every(k => k === 'status' || k === 'body')
    ) {
      if (result.status === 204) {
        res.writeHead(204);
        res.end();
        return;
      }
      return sendJson(res, result.status, result.body);
    }
    return sendJson(res, 200, result ?? null);
  } catch (err) {
    if (err instanceof HttpError)
      return sendJson(res, err.status, { erro: err.message, detalhes: err.details });
    console.error(`[${req.method} ${url.pathname}]`, err);
    return sendJson(res, 500, { erro: 'Algo deu errado do nosso lado. Tente de novo.' });
  }
}
