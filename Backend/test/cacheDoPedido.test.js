import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBancoMemoria } from '../src/config/bancoMemoria.js';
import { comCacheDoPedido, comLeiturasPorPedido } from '../src/config/cacheDoPedido.js';

/** Banco em memória com o cache do pedido, contando as leituras que chegam ao adaptador. */
function bancoContado() {
  const adaptador = criarBancoMemoria();
  const leituras = [];
  const lerOriginal = adaptador.ler;
  adaptador.ler = async caminho => {
    leituras.push(caminho);
    return lerOriginal(caminho);
  };
  return { banco: comLeiturasPorPedido(adaptador), leituras };
}

test('fora de um pedido não há cache: toda leitura vai ao banco', async () => {
  const { banco, leituras } = bancoContado();
  await banco.gravar('usuarios/ana/perfil', { nome: 'Ana' });
  await banco.ler('usuarios/ana/perfil');
  await banco.ler('usuarios/ana/perfil');
  assert.equal(leituras.length, 2);
});

test('no pedido, o mesmo caminho é lido uma vez, mesmo em paralelo, e cada um recebe uma cópia', async () => {
  const { banco, leituras } = bancoContado();
  await banco.gravar('usuarios/ana/perfil', { nome: 'Ana', prefs: { tema: 'tinta' } });
  await comCacheDoPedido(async () => {
    const [a, b] = await Promise.all([
      banco.ler('usuarios/ana/perfil'),
      banco.ler('/usuarios/ana/perfil/')
    ]);
    assert.equal(leituras.length, 1);
    a.prefs.tema = 'mexido';
    assert.equal(b.prefs.tema, 'tinta');
    assert.equal((await banco.ler('usuarios/ana/perfil')).prefs.tema, 'tinta');
    assert.deepEqual(await banco.listar('usuarios/ana/lista'), []);
    assert.deepEqual(await banco.listar('usuarios/ana/lista'), []);
  });
  assert.deepEqual(leituras, ['usuarios/ana/perfil', 'usuarios/ana/lista']);
});

test('gravar tira do cache o caminho, o que está acima e o que está embaixo; o resto continua', async () => {
  const { banco, leituras } = bancoContado();
  await banco.gravar('usuarios/ana/categorias/c1', { nome: 'Comida' });
  await comCacheDoPedido(async () => {
    await banco.listar('usuarios/ana/categorias');
    await banco.listar('usuarios/ana/lancamentos');
    await banco.ler('usuarios/ana/lancamentos/l1');
    const id = await banco.adicionar('usuarios/ana/lancamentos', { valor: 10 });
    leituras.length = 0;
    // As categorias seguem no cache; a coleção de lançamentos e o item foram esquecidos.
    await banco.listar('usuarios/ana/categorias');
    const lancamentos = await banco.listar('usuarios/ana/lancamentos');
    await banco.ler('usuarios/ana/lancamentos/l1');
    assert.deepEqual(lancamentos, [{ id, valor: 10 }]);
    assert.deepEqual(leituras, ['usuarios/ana/lancamentos', 'usuarios/ana/lancamentos/l1']);

    // Gravar um campo do item esquece a coleção lida inteira.
    await banco.atualizarVarios({ [`usuarios/ana/lancamentos/${id}/valor`]: 12 });
    assert.equal((await banco.listar('usuarios/ana/lancamentos'))[0].valor, 12);
    // Apagar a pessoa inteira esquece tudo dela.
    await banco.remover('usuarios/ana');
    assert.deepEqual(await banco.listar('usuarios/ana/categorias'), []);
  });
});

test('o cache acaba com o pedido, não guarda leitura que falhou nem tabelas grandes', async () => {
  const { banco, leituras } = bancoContado();
  await banco.gravar('precos/p1', { produto: 'Arroz' });
  let depois;
  await comCacheDoPedido(async () => {
    await banco.listar('precos');
    await banco.listar('precos');
    assert.equal(leituras.length, 2);
    // Trabalho que continua depois da resposta lê do banco, não do cache do pedido.
    depois = new Promise(resolve => setTimeout(resolve, 5)).then(() =>
      banco.ler('usuarios/ana/perfil')
    );
    await banco.ler('usuarios/ana/perfil');
  });
  leituras.length = 0;
  await depois;
  assert.deepEqual(leituras, ['usuarios/ana/perfil']);

  const falha = comLeiturasPorPedido({
    ...criarBancoMemoria(),
    ler: async () => {
      leituras.push('falhou');
      throw new Error('fora do ar');
    }
  });
  leituras.length = 0;
  await comCacheDoPedido(async () => {
    await assert.rejects(falha.ler('usuarios/ana/perfil'), /fora do ar/);
    await assert.rejects(falha.ler('usuarios/ana/perfil'), /fora do ar/);
  });
  assert.equal(leituras.length, 2);
});
