// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FONTES, PASTA_DAS_FONTES, TEXTO_DA_INTERFACE, gerarFonte } from '../scripts/fontes.mjs';

const css = () => readFile(join(process.cwd(), 'src/css/fonts.css'), 'utf8');

describe('fontes do site', () => {
  it('os arquivos de src/assets/fontes são os que scripts/fontes.mjs gera (npm run fontes)', async () => {
    for (const fonte of FONTES) {
      const noRepositorio = await readFile(`${PASTA_DAS_FONTES}${fonte.arquivo}`);
      expect(Buffer.compare(await gerarFonte(fonte), noRepositorio), fonte.arquivo).toBe(0);
    }
  });

  it('cabem no orçamento: a Inter abaixo de 50 KB e a Syne do logo embutível (menos de 4 KB)', async () => {
    const tamanho = async nome => (await readFile(`${PASTA_DAS_FONTES}${nome}`)).length;
    expect(await tamanho('inter.woff2')).toBeLessThan(50 * 1024);
    // O Vite embute no CSS o arquivo com menos de 4 KB (build.assetsInlineLimit).
    expect(await tamanho('syne-logo.woff2')).toBeLessThan(4096);
  });

  it('a Inter cobre os acentos do português, o ç, as aspas e o travessão', () => {
    for (const letra of 'áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇªº·“”‘’–—…€')
      expect(TEXTO_DA_INTERFACE, letra).toContain(letra);
  });

  it('o CSS não bloqueia a página: sem Google Fonts e com font-display em toda fonte', async () => {
    const texto = await css();
    expect(texto).not.toMatch(/fonts\.googleapis|@import/);
    const faces = texto.match(/@font-face\{[^}]*\}/g);
    for (const face of faces.filter(f => f.includes('src:url(')))
      expect(face).toMatch(/font-display:(swap|block)/);
    expect(texto).toContain("url('../assets/fontes/inter.woff2')");
    expect(texto).toContain("url('../assets/fontes/syne-logo.woff2')");
    expect(texto).not.toContain('Fraunces');
  });
});
