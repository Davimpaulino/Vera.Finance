import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

// Aviso "[segurança] SEGREDO_LOGIN ausente": sai quando a API sobe (em produção ou não), e não nos
// scripts locais que carregam os models com BANCO=memoria (npm run cobertura:cidades e outros).
const rodarNode = promisify(execFile);
const PASTA_DO_BACKEND = new URL('..', import.meta.url);

test('o script não mostra o aviso do SEGREDO_LOGIN; a API mostra ao subir', async () => {
  const ambiente = { ...process.env, NODE_ENV: '', SEGREDO_LOGIN: '' };
  // Carrega o script das cidades (ele põe BANCO=memoria), sem rodar o levantamento.
  const { stdout, stderr } = await rodarNode(
    process.execPath,
    ['--input-type=module', '-e', "await import('./scripts/cobertura-das-cidades.mjs');"],
    { cwd: PASTA_DO_BACKEND, env: ambiente }
  );
  assert.doesNotMatch(stdout + stderr, /SEGREDO_LOGIN/);
  // A API, em produção e sem SEGREDO_LOGIN, avisa ao subir.
  const api = spawn(process.execPath, ['src/server.js'], {
    cwd: PASTA_DO_BACKEND,
    env: { ...ambiente, NODE_ENV: 'production', BANCO: 'memoria', PORT: String(40000 + Math.floor(Math.random() * 20000)) }
  });
  let log = '';
  try {
    await new Promise((resolver, recusar) => {
      const ler = parte => {
        log += parte;
        if (/vera\.finance API em/.test(log)) resolver();
      };
      api.stdout.on('data', ler);
      api.stderr.on('data', ler);
      api.on('exit', () => recusar(new Error(`a API saiu: ${log}`)));
    });
  } finally {
    api.kill();
  }
  assert.match(log, /\[segurança\] SEGREDO_LOGIN ausente/);
});
