// Centro e raio (km) da consulta ao mapa em retângulo (RegiaoModel.consultaDosMercados com
// forma 'caixa'), que tem 150 m de folga em volta do círculo. Para os fetch de mentira dos testes.
export function daCaixa(consulta) {
  const achado = String(consulta).match(/\((-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)\)/);
  if (!achado) throw new Error(`consulta sem retângulo: ${consulta}`);
  const [sul, oeste, norte, leste] = achado.slice(1).map(Number);
  return {
    lat: (sul + norte) / 2,
    lng: (oeste + leste) / 2,
    raio: Math.round((((norte - sul) / 2) * 111320 - 150) / 1000)
  };
}
