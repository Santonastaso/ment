import { test, expect } from './fixtures.mjs';

test('visitors can explore matches and availability before requesting access @responsive', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.fixture?.setUser));
  await page.evaluate(() => window.fixture.setUser(null));
  const hero = page.getByRole('heading', { level: 1 });
  await expect(hero).toHaveText('Career advice from alumni');
  await expect(page.getByText(/MENT \/ 0\d/)).toHaveCount(0);
  await expect(page.locator('.landing-hero-index, .landing-preview-folio')).toHaveCount(0);
  await expect(page.locator('.network-person')).toHaveCount(4);
  for (const lang of ['fr', 'it', 'en']) {
    await page.getByRole('combobox').selectOption(lang);
    await expect(hero).toContainText({fr:'Conseils métier',it:'Consigli di carriera',en:'Career advice'}[lang]);
    await page.evaluate(() => document.fonts.ready);
    const bounds = await page.locator('.network-person strong').evaluateAll(labels =>
      labels.map(label => label.getBoundingClientRect()));
    expect(bounds[0].right).toBeLessThan(bounds[1].left);
    expect(bounds[2].right).toBeLessThan(bounds[3].left);
    await expect(page.locator('main')).not.toContainText(/Lambrate|Milano?|housing|exchange programme/i);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  const skill = page.getByRole('link', { name: /Financial modelling/ });
  await skill.focus();
  await expect(page.locator('.network-base[data-lit=true]')).toHaveCount(1);
  await expect(page.locator('.network-highlight')).toBeAttached();
  await page.locator('.landing-hero a[href="#how"]').click();
  await page.getByRole('button', { name: /valuation model/ }).click();
  await expect(page.locator('#match')).toContainText('Mia White');
  await expect(page.locator('#match')).toContainText('cash flow');
  if (page.viewportSize().width <= 760) {
    await expect(page.locator('#match h3')).toBeInViewport({ ratio: 0.95 });
  }
  await page.getByRole('button', { name: /weekly report/ }).click();
  await expect(page.locator('#match')).toContainText('Luca Rossi');
  await expect(page.locator('#match')).toContainText('Python script');
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.locator('output')).toHaveText('3');
  await page.getByRole('switch').click();
  await expect(page.getByRole('button', { name: 'More' })).toBeDisabled();
  await page.locator('#schools').scrollIntoViewIfNeeded();
  await expect(page.locator('.school-relay svg').first()).toBeVisible();
  await page.getByRole('link', { name: 'Request a pilot' }).last().click();
  await expect(page).toHaveURL(/\/request-access$/);
  await expect(page.getByText(/who should coordinate/)).toBeVisible();
  await page.goBack();
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByPlaceholder('you@university.edu')).toBeVisible();
});

test('a sample request can be edited and previewed with reduced motion @responsive', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.fixture?.setUser));
  await page.evaluate(() => window.fixture.setUser(null));
  const portrait = page.getByRole('link', { name: /Noor Haddad/ });
  await expect(portrait).toHaveCSS('animation-name', 'none');
  if (test.info().project.name === 'phone-webkit') await portrait.tap();
  else await portrait.press('Enter');
  const match = page.locator('#match');
  await expect(match).toContainText('Noor Haddad');
  await match.getByRole('button', { name: 'Write to Noor' }).click();
  const draft = match.getByRole('textbox');
  await draft.fill('   ');
  const pick = match.getByRole('button', { name: 'Pick a time' });
  await expect(pick).toBeDisabled();
  await draft.fill('Could we talk about my portfolio?');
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
  await expect(match).toContainText('Who could help?');
});
