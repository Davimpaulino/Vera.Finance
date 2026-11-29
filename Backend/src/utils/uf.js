import { normalize } from './text.js';

// Estado (UF) de um mercado ou de uma região, para não reconhecer uma rede regional fora dos
// estados onde ela tem loja (veja `ufs` em models/RedeModel.js). Sem UF conhecida, devolve null.

const NOMES = {
  AC: 'Acre',
  AL: 'Alagoas',
  AP: 'Amapá',
  AM: 'Amazonas',
  BA: 'Bahia',
  CE: 'Ceará',
  DF: 'Distrito Federal',
  ES: 'Espírito Santo',
  GO: 'Goiás',
  MA: 'Maranhão',
  MT: 'Mato Grosso',
  MS: 'Mato Grosso do Sul',
  MG: 'Minas Gerais',
  PA: 'Pará',
  PB: 'Paraíba',
  PR: 'Paraná',
  PE: 'Pernambuco',
  PI: 'Piauí',
  RJ: 'Rio de Janeiro',
  RN: 'Rio Grande do Norte',
  RS: 'Rio Grande do Sul',
  RO: 'Rondônia',
  RR: 'Roraima',
  SC: 'Santa Catarina',
  SP: 'São Paulo',
  SE: 'Sergipe',
  TO: 'Tocantins'
};
const PELO_NOME = new Map(Object.entries(NOMES).map(([sigla, nome]) => [normalize(nome), sigla]));

// Faixas de CEP de cada estado (5 primeiros números), dos Correios.
const FAIXAS_DE_CEP = [
  [1000, 19999, 'SP'],
  [20000, 28999, 'RJ'],
  [29000, 29999, 'ES'],
  [30000, 39999, 'MG'],
  [40000, 48999, 'BA'],
  [49000, 49999, 'SE'],
  [50000, 56999, 'PE'],
  [57000, 57999, 'AL'],
  [58000, 58999, 'PB'],
  [59000, 59999, 'RN'],
  [60000, 63999, 'CE'],
  [64000, 64999, 'PI'],
  [65000, 65999, 'MA'],
  [66000, 68899, 'PA'],
  [68900, 68999, 'AP'],
  [69000, 69299, 'AM'],
  [69300, 69399, 'RR'],
  [69400, 69899, 'AM'],
  [69900, 69999, 'AC'],
  [70000, 72799, 'DF'],
  [72800, 72999, 'GO'],
  [73000, 73699, 'DF'],
  [73700, 76799, 'GO'],
  [76800, 76999, 'RO'],
  [77000, 77999, 'TO'],
  [78000, 78899, 'MT'],
  [79000, 79999, 'MS'],
  [80000, 87999, 'PR'],
  [88000, 89999, 'SC'],
  [90000, 99999, 'RS']
];

/** "SP", "sp", "São Paulo" ou "Sao Paulo" → "SP". Outro texto → null. */
export function ufDe(texto) {
  const limpo = String(texto ?? '').trim();
  if (!limpo) return null;
  const sigla = limpo.toUpperCase();
  if (NOMES[sigla]) return sigla;
  return PELO_NOME.get(normalize(limpo)) || null;
}

/** UF de um CEP pela faixa dos Correios ("13334-100" → "SP"). CEP incompleto → null. */
export function ufDoCep(cep) {
  const digitos = String(cep ?? '').replace(/\D/g, '');
  if (digitos.length !== 8) return null;
  const prefixo = Number(digitos.slice(0, 5));
  return FAIXAS_DE_CEP.find(([de, ate]) => prefixo >= de && prefixo <= ate)?.[2] || null;
}

/** UF no fim de "Cidade - UF" (como o app guarda a cidade do perfil) ou de um endereço "…, UF". */
export function ufNoFim(texto) {
  const achado = /(?:^|[\s,/-])([A-Za-z]{2})\.?\s*$/.exec(String(texto ?? '').trim());
  return achado ? ufDe(achado[1]) : null;
}

/** UF de um mercado do mapa pelas tags do OpenStreetMap: addr:state ou, sem ele, addr:postcode. */
export const ufDasTags = (tags = {}) => ufDe(tags['addr:state']) || ufDoCep(tags['addr:postcode']);
