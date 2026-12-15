import { test, expect } from './fixtures.mjs';

async function visit(page) {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.fixture?.setUser));
  await page.evaluate(() => window.fixture.setUser(null));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Can we practise a case interview?');
}

test('visitors can try each career question and find the right sign-in path @responsive', async ({ page }) => {
  await visit(page);
  const strip = page.locator('.mentor-strip');
  const portraits = strip.getByRole('button');
  await expect(portraits).toHaveCount(4);
  await expect(portraits.first()).toHaveCSS("transition-property", /flex-grow/);
  for (const lang of ['fr', 'it', 'en']) {
    await page.getByRole('combobox').selectOption(lang);
    await expect(page.getByRole('heading', { level: 1 })).toContainText({fr:'simuler',it:'Proviamo',en:'practise'}[lang]);
    await page.evaluate(() => document.fonts.ready);
    expect(await portraits.evaluateAll(items => items.every(item => item.clientWidth >= 44))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  await strip.getByRole('button', { name: /Financial modelling/ }).click();
  await expect(page.locator('#exchange')).toContainText('cash flow');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#exchange')).toContainText('Python script');
  await page.getByRole('button', { name: 'For alumni' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'More' }).click();
  await expect(dialog.locator('output')).toHaveText('3');
  await dialog.getByRole('switch').click();
  await expect(dialog.getByRole('button', { name: 'More' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'For university teams' }).click();
  await dialog.getByRole('link', { name: 'Request a pilot' }).click();
  await expect(page).toHaveURL(/\/request-access$/);
  await expect(page.getByText(/who should coordinate/)).toBeVisible();
  await page.goBack();
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByPlaceholder('you@university.edu')).toBeVisible();
});

test('each mentor keeps a separate sample draft and time with reduced motion @responsive', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await visit(page);
  const noor = page.getByRole('button', { name: /Noor Haddad/ });
  await expect(noor).toHaveCSS('transition-duration', '0s');
  if (test.info().project.name === 'phone-webkit') await noor.tap();
  else await noor.press('Enter');
  const match = page.locator('#exchange');
  await match.getByRole('button', { name: 'Write to Noor' }).click();
  const draft = match.getByRole('textbox');
  await draft.fill('   ');
  await expect(draft).toHaveValue('   ');
  const pick = match.getByRole('button', { name: 'Pick a time' });
  await expect(pick).toBeDisabled();
  await draft.fill('Could we talk about my portfolio?');
  await page.getByRole('combobox').selectOption('fr');
  await expect(match.getByRole('heading')).toHaveText('Écrire à Noor');
  await expect(draft).toHaveValue('Could we talk about my portfolio?');
  await page.getByRole('combobox').selectOption('en');
  await page.getByRole('button', { name: /Sam Okafor/ }).click();
  await match.getByRole('button', { name: 'Write to Sam' }).click();
  await expect(draft).toHaveValue(/Hi Sam/);
  await noor.click();
  await expect(draft).toHaveValue('Could we talk about my portfolio?');
  await pick.click();
  const preview = match.getByRole('button', { name: 'Preview request' });
  await expect(preview).toBeDisabled();
  await match.getByRole('button', { name: 'Tue 12:30' }).click();
  await match.getByRole('button', { name: 'Back' }).click();
  await expect(draft).toHaveValue('Could we talk about my portfolio?');
  await pick.click();
  await preview.click();
  await expect(match).toContainText('Could we talk about my portfolio?');
  await expect(match).toContainText('Tue 12:30');
  await match.getByRole('button', { name: 'Start over' }).click();
  await expect(match).toContainText('Which project should I show first?');
});
