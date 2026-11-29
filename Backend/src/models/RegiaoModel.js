import { banco } from '../config/banco.js';
import { GeoModel, IDENTIFICACAO } from './GeoModel.js';
import { RedeModel } from './RedeModel.js';
import { ufDasTags, ufDe, ufNoFim } from '../utils/uf.js';

// Mercados de verdade perto de um ponto, pelo OpenStreetMap (API Overpass, gratuita).
// A resposta fica guardada por 7 dias por região para não repetir a consulta a cada busca.
const SERVIDORES = [
  'https://overpass-api.de/api/interpreter',
  // Servidor de reserva na União Europeia (antes era um servidor na Rússia, fora do padrão da LGPD
  // para transferência internacional).
  'https://overpass.kumi.systems/api/interpreter'
];
const VALIDADE_MS = 7 * 24 * 60 * 60 * 1000;
const RAIO_MAXIMO_KM = 15;
// Cada região guarda a lista inteira de mercados (centenas numa capital), então a memória tem
// teto: passou dele, sai a região usada há mais tempo. Ela continua no banco pelos 7 dias e volta
// de lá, sem consultar o mapa de novo.
const MAXIMO_EM_MEMORIA = 100;
const emCache = new Map();
const emAndamento = new Map();
const esperar = ms => new Promise(resolver => setTimeout(resolver, ms));

/** Região guardada em memória e ainda válida. A usada agora vai para o fim da fila de saída. */
function daMemoria(chave) {
  const mercados = emCache.get(chave);
  if (!mercados) return null;
  emCache.delete(chave);
  if (Date.now() - mercados.em > VALIDADE_MS) return null;
  emCache.set(chave, mercados);
  return mercados;
}

function lembrar(chave, mercados) {
  emCache.delete(chave);
  emCache.set(chave, mercados);
  // O Map guarda a ordem de entrada: o primeiro é o usado há mais tempo.
  while (emCache.size > MAXIMO_EM_MEMORIA) emCache.delete(emCache.keys().next().value);
}

const chaveDaRegiao = (origem, raioKm) =>
  `${Number(origem.lat).toFixed(2)}_${Number(origem.lng).toFixed(2)}_${raioKm}`.replace(/[.-]/g, m =>
    m === '.' ? 'p' : 'm'
  );

function endereco(tags) {
  const rua = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(', ');
  return [rua, tags['addr:suburb'], tags['addr:city']].filter(Boolean).join(' · ');
}

// Farmácia marcada como mercado no mapa (a consulta só pede shop=supermarket e shop=wholesale, mas
// às vezes vem uma drogaria com essa marcação): fica de fora.
const FARMACIA = /farm[aá]cia|drogaria/i;
const ehFarmacia = (tags, nome) =>
  tags.amenity === 'pharmacy' ||
  tags.healthcare === 'pharmacy' ||
  ['chemist', 'pharmacy'].includes(tags.shop) ||
  FARMACIA.test(nome);

function paraMercado(elemento) {
  const tags = elemento.tags || {};
  const nome = tags.name || tags.brand;
  if (!nome || ehFarmacia(tags, `${tags.name || ''} ${tags.brand || ''}`)) return null;
  const lat = elemento.lat ?? elemento.center?.lat;
  const lng = elemento.lon ?? elemento.center?.lon;
  if (lat == null || lng == null) return null;
  // UF do próprio mercado (addr:state ou o CEP), quando o mapa tem: rede regional de outro estado
  // não é reconhecida (veja `ufs` no RedeModel).
  const uf = ufDasTags(tags);
  const rede = RedeModel.identificar(tags.name, tags.brand, { uf });
  return {
    id: `osm-${elemento.type[0]}${elemento.id}`,
    nome,
    marca: tags.brand || '',
    endereco: endereco(tags),
    ...(uf ? { uf } : {}),
    lat,
    lng,
    tipo:
      tags.shop === 'wholesale' || /atacad/i.test(nome) || rede?.tipo === 'atacado'
        ? 'atacado'
        : 'mercado',
    redeId: rede ? rede.id : null,
    origem: 'mapa'
  };
}

const ESPERA_PADRAO_MS = 25000;
const METROS_POR_GRAU = 111320;
const MAXSIZE_DA_CONSULTA = 128 * 1024 * 1024;

/**
 * Como o app pergunta ao mapa, pelo raio. Numa capital, a resposta para 15 km leva de 29 a 41 s no
 * overpass-api.de (levantamento das cidades, 29/11/2026): com 25 s, o verificador de CEP (15 km)
 * falhava nas capitais. Acima de 5 km o pedido espera 60 s ([timeout:55] na consulta); até 5 km,
 * 25 s, como antes. O servidor de reserva espera no máximo 45 s, e a busca inteira (com as
 * repetições) tem um prazo, para quem está na tela não ficar minutos esperando.
 * A consulta é o retângulo em volta do raio (a mais leve; veja consultaDosMercados).
 */
export function mapaDoApp(raioKm) {
  const grande = raioKm > 5;
  const esperaMs = grande ? 60_000 : ESPERA_PADRAO_MS;
  return {
    esperaMs,
    esperaReservaMs: Math.min(esperaMs, 45_000),
    prazoMs: esperaMs + 30_000,
    consulta: { forma: 'caixa', timeoutS: grande ? 55 : 25, maxsize: MAXSIZE_DA_CONSULTA }
  };
}

/**
 * Consulta Overpass dos supermercados e atacados a até `raioKm` do ponto (com 150 m de folga).
 * `forma: 'circulo'` usa (around:...). `forma: 'caixa'` (o app e o script das cidades) pede o
 * retângulo em volta do mesmo círculo: o Overpass só confere o índice, sem medir a distância de
 * cada rua, e pesa menos numa capital. Vem um pouco mais (os cantos), mas os cantos saem antes de
 * guardar a região e mercadosPerto confere a distância de cada mercado ao ponto, então o resultado
 * é o mesmo do círculo.
 * `timeoutS` e `maxsize` (bytes) vão na própria consulta: o servidor aceita mais fácil uma
 * consulta que pede menos memória que o padrão dele (512 MiB).
 */
export function consultaDosMercados(origem, raioKm, { forma = 'circulo', timeoutS = 25, maxsize = null } = {}) {
  // O ponto vai arredondado (~100 m): o mapa não precisa do endereço exato de quem pergunta.
  const lat = Number(Number(origem.lat).toFixed(3));
  const lng = Number(Number(origem.lng).toFixed(3));
  const metros = Math.round(raioKm * 1000) + 150;
  let area;
  if (forma === 'caixa') {
    const dLat = metros / METROS_POR_GRAU;
    const dLng = metros / (METROS_POR_GRAU * Math.cos((lat * Math.PI) / 180));
    const borda = valor => valor.toFixed(4);
    area = `(${borda(lat - dLat)},${borda(lng - dLng)},${borda(lat + dLat)},${borda(lng + dLng)})`;
  } else area = `(around:${metros},${lat.toFixed(3)},${lng.toFixed(3)})`;
  const limites = `[timeout:${timeoutS}]${maxsize ? `[maxsize:${maxsize}]` : ''}`;
  if (forma === 'caixa')
    return `[out:json]${limites};nwr["shop"~"^(supermarket|wholesale)$"]${area};out center tags qt;`;
  return `[out:json]${limites};(nwr[shop=supermarket]${area};nwr[shop=wholesale]${area};);out center tags;`;
}

/**
 * Tira a rede do mercado quando ela é regional e não tem loja no estado dele: o do próprio mercado
 * (tags do mapa) ou, sem ele, o da região. Também vale para regiões guardadas antes das `ufs`.
 */
function semRedeDeFora(mercado, ufDaRegiao) {
  if (!mercado.redeId) return mercado;
  const rede = RedeModel.buscar(mercado.redeId);
  return RedeModel.temLojaNaUf(rede, mercado.uf || ufDaRegiao) ? mercado : { ...mercado, redeId: null };
}

const segundos = ms => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

// "Servidor ocupado agora" (limite de uso, 502, 503, 504): vale repetir no mesmo servidor depois
// de uma pausa curta. O overpass-api.de dá 502 de vez em quando, em menos de 2 s.
const OCUPADO = new Set([429, 502, 503, 504]);
const VEZES_NO_PRINCIPAL = 3;

/**
 * Pergunta ao mapa. Devolve a lista ou null se nenhum servidor respondeu.
 * Ordem: o overpass-api.de até 3 vezes (repete só quando ele diz que está ocupado, com
 * `pausaMs` entre as vezes; o dobro depois de um 429), o servidor de reserva uma vez e o
 * overpass-api.de mais uma vez.
 * `esperaMs` é quanto cada pedido ao overpass-api.de espera a resposta, e `esperaReservaMs`, o
 * pedido ao de reserva (que respondeu em 95 s, ou não respondeu, nas capitais em 29/11/2026).
 * `prazoMs` é o tempo da busca inteira: o pedido seguinte espera só o que falta, e sem tempo a
 * busca para. `registrar(texto)` recebe uma linha por tentativa (servidor, status HTTP ou erro,
 * tempo); o app não passa nada e não registra.
 */
async function consultar(
  origem,
  raioKm,
  {
    esperaMs = ESPERA_PADRAO_MS,
    esperaReservaMs = esperaMs,
    prazoMs = Infinity,
    pausaMs = 2000,
    consulta = {},
    registrar
  } = {}
) {
  const texto = consultaDosMercados(origem, raioKm, consulta);
  const comeco = Date.now();
  const anotar = linha => {
    try {
      registrar?.(linha);
    } catch {
      // Quem registra não pode derrubar a consulta.
    }
  };

  /** Um pedido. Devolve { lista } ou { ocupado, status }; { semTempo: true } se o prazo acabou. */
  async function pedir(servidor, espera) {
    const tempo = Math.min(espera, prazoMs - (Date.now() - comeco));
    // Menos de 1 s (ou do tempo do pedido, se for menor) não dá para uma resposta do mapa.
    if (tempo < Math.min(1000, espera)) return { semTempo: true };
    const nome = new URL(servidor).hostname;
    const inicio = Date.now();
    try {
      const resposta = await fetch(servidor, {
        method: 'POST',
        headers: {
          'User-Agent': IDENTIFICACAO,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: `data=${encodeURIComponent(texto)}`,
        signal: AbortSignal.timeout(tempo)
      });
      if (!resposta.ok) {
        anotar(`${nome}: HTTP ${resposta.status} em ${segundos(Date.now() - inicio)}`);
        return { ocupado: OCUPADO.has(resposta.status), status: resposta.status };
      }
      const dados = await resposta.json();
      // Com [out:json], estouro de tempo ou de memória no Overpass volta 200 com um "remark" e a
      // lista pela metade: conta como falha, para não guardar uma região vazia por 7 dias.
      if (/runtime error/i.test(dados.remark || '')) {
        anotar(`${nome}: ${dados.remark} (${segundos(Date.now() - inicio)})`);
        return { ocupado: false };
      }
      const lista = (dados.elements || []).map(paraMercado).filter(Boolean);
      anotar(
        `${nome}: ${lista.length} ${lista.length === 1 ? 'mercado' : 'mercados'} em ${segundos(Date.now() - inicio)}`
      );
      return { lista };
    } catch (erro) {
      const motivo =
        erro?.name === 'TimeoutError' ? `sem resposta em ${segundos(tempo)}` : erro?.message || String(erro);
      anotar(`${nome}: ${motivo}`);
      return { ocupado: false };
    }
  }

  const [principal, reserva] = SERVIDORES;
  for (let vez = 1; vez <= VEZES_NO_PRINCIPAL; vez += 1) {
    const resultado = await pedir(principal, esperaMs);
    if (resultado.lista) return resultado.lista;
    if (resultado.semTempo) return null;
    if (!resultado.ocupado || vez === VEZES_NO_PRINCIPAL) break;
    await esperar(resultado.status === 429 ? pausaMs * 2 : pausaMs);
  }
  for (const [servidor, espera] of [
    [reserva, esperaReservaMs],
    [principal, esperaMs]
  ]) {
    const resultado = await pedir(servidor, espera);
    if (resultado.lista) return resultado.lista;
    if (resultado.semTempo) return null;
  }
  return null;
}

export const RegiaoModel = {
  /**
   * Mercados num raio do ponto, do mais perto para o mais longe, com a rede reconhecida.
   * Devolve null quando o mapa não respondeu.
   *
   * `guardar: false` (o verificador público de CEP, que qualquer um chama sem login) usa o que já
   * estiver guardado, mas o que vier do mapa não é gravado no banco nem fica na memória: pedido
   * anônimo não faz o banco nem a memória crescerem.
   *
   * `uf` é o estado da região. Sem ele, vem do fim de `origem.cidade` ("Campinas - SP", como o app
   * guarda a cidade do perfil e como sai do ViaCEP) ou de `origem.uf`. Rede regional (`ufs` no
   * RedeModel) sem loja nesse estado não é reconhecida nos mercados que o mapa não diz o estado.
   *
   * `registrar` e o plano do mapa (`esperaMs`, `esperaReservaMs`, `prazoMs`, `pausaMs`, `consulta`)
   * são do script das cidades (scripts/cobertura-das-cidades.mjs): uma linha por tentativa no
   * console e mais tempo de espera. Quem passa `esperaMs` passa o plano inteiro. O app não passa
   * nada e usa mapaDoApp(raio).
   */
  async mercadosPerto(origem, raioKm, { guardar = true, uf = null, ...mapa } = {}) {
    if (!GeoModel.temCoordenadas(origem)) return [];
    // Raio em km inteiros: 5 e 5,0001 são a mesma região (e a mesma consulta ao mapa).
    const raio = Math.min(RAIO_MAXIMO_KM, Math.max(1, Math.round(Number(raioKm) || 5)));
    if (!mapa.esperaMs) mapa = { ...mapaDoApp(raio), ...mapa };
    const ufDaRegiao = ufDe(uf) || ufNoFim(origem.cidade) || ufDe(origem.uf);
    const chave = chaveDaRegiao(origem, raio);
    let mercados = daMemoria(chave);
    if (!mercados) {
      const chaveDaCarga = guardar ? chave : `${chave}|sem-guardar`;
      // Pedidos ao mesmo tempo esperam a mesma carga. Quem não guarda pode esperar a carga de
      // quem guarda (dá o mesmo resultado); o contrário não, para a região não deixar de ser gravada.
      let carga = emAndamento.get(chave) || emAndamento.get(chaveDaCarga);
      if (!carga) {
        carga = this.carregar(chave, origem, raio, { guardar, ...mapa }).finally(() =>
          emAndamento.delete(chaveDaCarga)
        );
        emAndamento.set(chaveDaCarga, carga);
      }
      mercados = await carga;
      if (!mercados) return null;
    }
    return mercados.lista
      .map(mercado => ({ ...mercado, distanciaKm: GeoModel.distanciaKm(origem, mercado) }))
      .filter(mercado => mercado.distanciaKm <= raio)
      .map(mercado => semRedeDeFora(mercado, ufDaRegiao))
      .sort((a, b) => a.distanciaKm - b.distanciaKm);
  },

  // Uma consulta por região de cada vez: pedidos ao mesmo tempo esperam a mesma resposta.
  async carregar(chave, origem, raio, { guardar = true, ...mapa } = {}) {
    const salvo = await banco.ler(`regioes/${chave}`).catch(() => null);
    let mercados;
    if (salvo && Date.now() - new Date(salvo.em).getTime() < VALIDADE_MS) {
      mercados = { em: new Date(salvo.em).getTime(), lista: Object.values(salvo.lista || {}) };
    } else {
      const doMapa = await consultar(origem, raio, mapa);
      if (!doMapa) return null;
      // A consulta em retângulo traz também os cantos: saem aqui, para a região guardada ser a mesma
      // do círculo (com a folga de 150 m da consulta).
      const lista = doMapa.filter(mercado => GeoModel.distanciaKm(origem, mercado) <= raio + 0.15);
      mercados = { em: Date.now(), lista };
      if (guardar)
        banco.gravar(`regioes/${chave}`, { em: new Date().toISOString(), lista }).catch(() => {});
    }
    if (guardar) lembrar(chave, mercados);
    return mercados;
  }
};
