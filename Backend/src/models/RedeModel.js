import { ufDe } from '../utils/uf.js';

// Redes de supermercado com preços públicos no site, de onde vem o "preço do site".
// `nomes` reconhece a rede pelo nome ou pela marca do mercado no mapa.
// `plataforma` diz como ler o site: vtex (catálogo VTEX com regionalização por CEP),
// gpa (Pão de Açúcar, loja escolhida pelo CEP), paguemenos (página de busca), tenda (API pública
// do Tenda Atacado), occ (Oracle Commerce, busca pública) ou sfcc (Salesforce Commerce Cloud,
// grade de busca pública: São Vicente).
// `ufs` (só nas redes regionais) lista os estados onde a rede tem loja. Mercado de outro estado com
// o mesmo nome não é reconhecido como a rede: "Pague Menos" em Fortaleza é a rede de farmácias, e
// não o supermercado do interior de SP. Sem `ufs`, a rede vale no Brasil todo. Na dúvida sobre os
// estados de uma rede, não ponha `ufs`: uma loja de verdade recusada some da comparação.
// Ficaram de fora redes que não publicam preço (Carrefour, Assaí, Dia, BH, Sonda…) e redes cuja
// plataforma exige login para consultar (VipCommerce, oSuper: Comper, Fort, Condor, Koch).
export const REDES = [
  {
    id: 'atacadao',
    nome: 'Atacadão',
    site: 'https://www.atacadao.com.br',
    nomes: /atacad[aã]o/i,
    tipo: 'atacado',
    plataforma: 'vtex'
  },
  {
    id: 'samsclub',
    nome: "Sam's Club",
    site: 'https://www.samsclub.com.br',
    nomes: /sam'?s\s*club/i,
    tipo: 'atacado',
    plataforma: 'vtex'
  },
  {
    id: 'savegnago',
    nome: 'Savegnago',
    site: 'https://www.savegnago.com.br',
    nomes: /savegnago/i,
    ufs: ['SP'],
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'covabra',
    nome: 'Covabra',
    site: 'https://www.covabra.com.br',
    nomes: /covr?abra/i,
    ufs: ['SP'],
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'giassi',
    nome: 'Giassi',
    site: 'https://www.giassi.com.br',
    nomes: /giassi/i,
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'angeloni',
    nome: 'Angeloni',
    site: 'https://www.angeloni.com.br/super',
    nomes: /angeloni/i,
    ufs: ['SC', 'PR'],
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'zonasul',
    nome: 'Zona Sul',
    site: 'https://www.zonasul.com.br',
    nomes: /zona\s*sul/i,
    ufs: ['RJ'],
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'prezunic',
    nome: 'Prezunic',
    site: 'https://www.prezunic.com.br',
    nomes: /prezunic/i,
    ufs: ['RJ'],
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'mambo',
    nome: 'Mambo',
    site: 'https://www.mambo.com.br',
    nomes: /mambo/i,
    ufs: ['SP'],
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'bistek',
    nome: 'Bistek',
    site: 'https://www.bistek.com.br',
    nomes: /bistek/i,
    ufs: ['SC', 'RS'],
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'hortifruti',
    nome: 'Hortifruti',
    site: 'https://www.hortifruti.com.br',
    nomes: /^hortifruti(\s*[-–|·:]|\s*$)|natural\s+da\s+terra/i,
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'supernosso',
    nome: 'Super Nosso',
    site: 'https://www.supernosso.com',
    nomes: /super\s*nosso/i,
    ufs: ['MG'],
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'gbarbosa',
    nome: 'GBarbosa',
    site: 'https://www.gbarbosa.com.br',
    nomes: /g\.?\s*barbosa/i,
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'amigao',
    nome: 'Amigão',
    site: 'https://amigao.vtexcommercestable.com.br',
    nomes: /amig[aã]o/i,
    ufs: ['SP', 'MS'],
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'giga',
    nome: 'Giga Atacado',
    site: 'https://www.giga.com.vc',
    nomes: /giga\s*atacad/i,
    ufs: ['SP'],
    tipo: 'atacado',
    plataforma: 'vtex'
  },
  {
    id: 'mercantil',
    nome: 'Mercantil Atacado',
    site: 'https://www.mercantilatacado.com.br',
    nomes: /mercantil\s*(atacad|rodrigues)/i,
    tipo: 'atacado',
    plataforma: 'vtex'
  },
  {
    id: 'zaffari',
    nome: 'Zaffari',
    site: 'https://www.zaffari.com.br',
    nomes: /zaffari/i,
    ufs: ['RS', 'SP'],
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'supermuffato',
    nome: 'Super Muffato',
    site: 'https://www.supermuffato.com.br',
    nomes: /muffato/i,
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'hiperideal',
    nome: 'Hiperideal',
    site: 'https://www.hiperideal.com.br',
    nomes: /hiper\s*ideal/i,
    ufs: ['BA'],
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'rissul',
    nome: 'Rissul',
    site: 'https://www.rissul.com.br',
    nomes: /rissul|unidasul/i,
    ufs: ['RS'],
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'oba',
    nome: 'Oba Hortifruti',
    site: 'https://www.obahortifruti.com.br',
    nomes: /\boba\b.*hortifruti|oba\s*(hortifruti|mercado)/i,
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'coop',
    nome: 'Coop',
    site: 'https://www.coopsupermercado.com.br',
    nomes: /^coop\b|\bcoop\s*(supermercado|cooperativa)/i,
    ufs: ['SP'],
    tipo: 'mercado',
    plataforma: 'vtex'
  },
  {
    id: 'saovicente',
    nome: 'São Vicente',
    site: 'https://www.svicente.com.br',
    // "São Vicente" também é cidade: só vale quando o nome fala do supermercado (ou da marca).
    nomes: /super(mercados?)?\s+s[aã]o\s+vicente|^s[aã]o\s+vicente(\s+(super|online|express))?\s*$|svicente/i,
    ufs: ['SP'],
    tipo: 'mercado',
    plataforma: 'sfcc',
    siteSfcc: 'Sites-SaoVicente-Site'
  },
  {
    id: 'tenda',
    nome: 'Tenda Atacado',
    site: 'https://www.tendaatacado.com.br',
    nomes: /tenda\s*atacad|^tenda$/i,
    ufs: ['SP'],
    tipo: 'atacado',
    plataforma: 'tenda'
  },
  {
    id: 'confianca',
    nome: 'Confiança',
    site: 'https://www.confianca.com.br',
    nomes: /confian[cç]a\s*(super|max)|super(mercados?)?\s*confian[cç]a/i,
    ufs: ['SP'],
    tipo: 'mercado',
    plataforma: 'occ'
  },
  {
    id: 'paodeacucar',
    nome: 'Pão de Açúcar',
    site: 'https://www.paodeacucar.com',
    nomes: /p[aã]o\s+de\s+a[cç][uú]car/i,
    tipo: 'mercado',
    plataforma: 'gpa',
    marcaGpa: 'pa'
  },
  {
    id: 'paguemenos',
    nome: 'Pague Menos',
    site: 'https://www.superpaguemenos.com.br',
    nomes: /pague\s*menos/i,
    ufs: ['SP'],
    tipo: 'mercado',
    plataforma: 'paguemenos'
  }
];

/** A rede tem loja na UF? Sem `ufs` (rede nacional) ou sem UF conhecida, sim. */
export const temLojaNaUf = (rede, uf) => !rede?.ufs || !uf || rede.ufs.includes(uf);

export const RedeModel = {
  listar: () => REDES,

  buscar: id => REDES.find(rede => rede.id === id) || null,

  temLojaNaUf,

  /**
   * Rede de um mercado pelo nome ou pela marca. O último argumento pode ser `{ uf }`, o estado do
   * mercado (ou da região): a rede regional que não tem loja nessa UF não é reconhecida.
   */
  identificar(...textos) {
    const opcoes = textos.length && typeof textos.at(-1) === 'object' && textos.at(-1) ? textos.pop() : {};
    const uf = ufDe(opcoes.uf);
    const partes = textos.filter(Boolean).map(String);
    const texto = partes.join(' ');
    // Testa o nome e a marca juntos e também cada um sozinho (a marca "São Vicente" só é
    // reconhecida quando aparece inteira, para não confundir com a cidade).
    return (
      REDES.find(
        rede =>
          (rede.nomes.test(texto) || partes.some(parte => rede.nomes.test(parte))) &&
          temLojaNaUf(rede, uf)
      ) || null
    );
  }
};
