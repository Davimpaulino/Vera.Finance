// Catálogo de componentes (/catalogo): abre sem login, fica fora do Google, carrega as fontes da
// vera e passa no axe nos dois temas. A captura da página inteira vai junto no relatório.
import { expect, test, usarTema, violacoesWcag } from './apoio.js';

for (const tema of ['tinta', 'papel'])
  test(`catálogo no ${tema}`, async ({ page }, info) => {
    await usarTema(page, tema);
    await page.goto('/catalogo', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: 'Base do redesenho' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', tema);
    await expect(page.locator('.catalogo')).toHaveAttribute('data-theme', tema);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    await expect(page).toHaveTitle('Catálogo de componentes · vera.finance');

    // Inter no texto e Syne no logo, das fontes do próprio site.
    const fontes = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replaceAll('"', ''));
    });
    expect(fontes).toEqual(expect.arrayContaining(['Inter', 'Syne']));

    expect(await violacoesWcag(page)).toEqual([]);
    await info.attach(`catalogo-${tema}`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png'
    });
  });

test('"Reduzir transparência" deixa os cards e as barras sólidos', async ({ page }) => {
  await page.goto('/catalogo', { waitUntil: 'networkidle' });
  const card = page.locator('.catalogo .vera-card').first();
  const barra = page.locator('.catalogo__topo');
  const filtro = local => local.evaluate(el => getComputedStyle(el).backdropFilter);
  expect(await filtro(card)).not.toBe('none');
  expect(await filtro(barra)).not.toBe('none');

  await page.getByRole('switch', { name: 'Reduzir transparência' }).check();
  await expect(page.locator('.catalogo')).toHaveClass(/sem-vidro/);
  // Com "reduzir movimento", css/base.css ainda deixa uma transição de 0,01 ms: o valor final
  // chega no quadro seguinte.
  await expect.poll(() => filtro(card)).toBe('none');
  await expect.poll(() => filtro(barra)).toBe('none');
});
