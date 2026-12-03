// Fontes do site, servidas pelo próprio site (sem o Google Fonts, que bloqueava a primeira pintura).
// Os arquivos de src/assets/fontes/ saem daqui, com subset-font (o mesmo de scripts/icones.mjs):
// - Inter (interface e valores): os caracteres do português, com os eixos de peso (400 a 800) e
//   de tamanho óptico, e todos os recursos da fonte (números tabulares, por exemplo);
// - Syne (só o logo): só as letras de "vera.finance", no peso 700. Fica tão pequena que o Vite
//   embute no CSS, e o logo nunca aparece em outra fonte.
// As duas são da licença SIL Open Font License 1.1 (sem nome reservado); o aviso de copyright e a
// licença vão dentro de cada arquivo (tabela name, ids 0, 13 e 14).
// Para gerar de novo (depois de atualizar @fontsource-variable/*): npm run fontes
// O teste test/fontes.test.js confere que os arquivos do repositório são os que este script gera.
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const require = createRequire(import.meta.url);

const faixa = (de, ate) =>
  Array.from({ length: ate - de + 1 }, (_, i) => String.fromCodePoint(de + i)).join('');

/**
 * Caracteres da interface: ASCII, Latin-1 (acentos, ç, ª, º, ·, ×), aspas, travessões, reticências,
 * espaços finos (o Intl usa alguns em datas e valores), €, ™, setas e o sinal de menos.
 */
export const TEXTO_DA_INTERFACE =
  faixa(0x20, 0x7e) +
  faixa(0xa0, 0xff) +
  faixa(0x2000, 0x200b) +
  faixa(0x2010, 0x2027) +
  faixa(0x202f, 0x203a) +
  '€™←↑→↓−';

/** As letras do logotipo ("vera" + "." + "finance"). */
export const TEXTO_DA_MARCA = 'vera.finance';

const NOMES_COM_A_LICENCA = [0, 1, 2, 3, 4, 5, 6, 13, 14];

export const FONTES = [
  {
    arquivo: 'inter.woff2',
    origem: '@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2',
    texto: TEXTO_DA_INTERFACE,
    opcoes: { variationAxes: { wght: { min: 400, max: 800 } } }
  },
  {
    arquivo: 'syne-logo.woff2',
    origem: '@fontsource-variable/syne/files/syne-latin-wght-normal.woff2',
    texto: TEXTO_DA_MARCA,
    opcoes: { variationAxes: { wght: 700 } }
  }
];

export const PASTA_DAS_FONTES = fileURLToPath(new URL('../src/assets/fontes/', import.meta.url));

/** Gera o arquivo de uma fonte (Buffer woff2). */
export async function gerarFonte({ origem, texto, opcoes }) {
  return subsetFont(await readFile(require.resolve(origem)), texto, {
    targetFormat: 'woff2',
    preserveNameIds: NOMES_COM_A_LICENCA,
    ...opcoes
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const fonte of FONTES) {
    const dados = await gerarFonte(fonte);
    await writeFile(`${PASTA_DAS_FONTES}${fonte.arquivo}`, dados);
    console.log(`${fonte.arquivo}: ${(dados.length / 1024).toFixed(1)} KB`);
  }
}
