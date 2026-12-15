import { test, expect } from './fixtures.mjs';

test('visitors can explore matches and availability before requesting access @responsive', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.fixture?.setUser));
  await page.evaluate(() => window.fixture.setUser(null));
  const hero = page.getByRole('heading', { level: 1 });
  await expect(hero).toHaveText('What did they ask in your interview?');
  await expect(page.getByText(/MENT \/ 0\d/)).toHaveCount(0);
  await expect(page.locator('.landing-hero-index, .landing-preview-folio')).toHaveCount(0);
  await expect.poll(() => page.locator('.landing-hero img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  for (const lang of ['fr', 'it', 'en']) {
    await page.getByRole('combobox').selectOption(lang);
    await expect(hero).toContainText({fr:'en entretien',it:'al colloquio',en:'in your interview'}[lang]);
    await page.evaluate(() => document.fonts.ready);
    await expect(hero).toHaveCSS('font-family', /Newsreader/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  await page.locator('.landing-hero a[href="#how"]').click();
  await page.getByRole('button', { name: /Milan/ }).click();
  await expect(page.locator('#match')).toContainText('Mia White');
  if (page.viewportSize().width <= 760) {
    await expect(page.locator('#match blockquote')).toBeInViewport({ ratio: 0.95 });
  }
  await page.getByRole('button', { name: /data science/ }).click();
  await expect(page.locator('#match')).toContainText('Luca Rossi');
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.locator('output')).toHaveText('3');
  await page.getByRole('switch').click();
  await expect(page.getByRole('button', { name: 'More' })).toBeDisabled();
  await page.getByRole('link', { name: 'Request a pilot' }).last().click();
  await expect(page).toHaveURL(/\/request-access$/);
  await expect(page.getByText(/who should coordinate/)).toBeVisible();
  await page.goBack();
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByPlaceholder('you@university.edu')).toBeVisible();
});
