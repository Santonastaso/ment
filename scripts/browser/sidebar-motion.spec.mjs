import { test, expect } from './fixtures.mjs';

async function finishMotion(element) {
  await element.evaluate(async node => {
    await Promise.all(node.getAnimations().map(animation => animation.finished.catch(() => {})));
  });
}

test('sidebar uses shared surfaces, stable icon placement and a quiet press @responsive', async ({ page }) => {
  await page.goto('/');
  const sidebar = page.locator('#app-sidebar');
  const phone = page.viewportSize().width <= 700;
  const trigger = page.getByRole('button', { name: 'Open navigation' });
  if (phone) await trigger.click();
  await expect(sidebar).toBeVisible();
  await finishMotion(sidebar);
  const home = sidebar.getByRole('link', { name: 'Home', exact: true });
  await expect(home).toHaveAttribute('aria-current', 'page');
  expect((await home.boundingBox()).height).toBe(phone ? 48 : 40);
  expect(await sidebar.evaluate(node => {
    const style = getComputedStyle(node);
    return style.getPropertyValue('--sidebar').trim() === style.getPropertyValue('--surface').trim();
  })).toBe(true);
  expect(await sidebar.evaluate(node => getComputedStyle(node).transitionDuration.split(',')[0])).toBe(phone ? '0.3s' : '0.28s');
  if (phone) {
    expect(await sidebar.evaluate(node => getComputedStyle(node).transform)).toBe('matrix(1, 0, 0, 1, 0, 0)');
    await home.focus();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(sidebar).toBeHidden();
    await expect(page.locator('.mobile-nav-scrim')).toHaveCSS('opacity', '0');
  } else {
    const icon = home.locator('svg');
    const before = (await icon.boundingBox()).x;
    const box = await home.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(home).toHaveCSS('scale', '0.98');
    await page.mouse.move(box.x + box.width + 15, box.y + box.height / 2);
    await page.mouse.up();
    await expect(home).toHaveCSS('scale', '1');
    await sidebar.getByRole('button', { name: 'Close sidebar' }).first().click();
    await finishMotion(sidebar);
    await expect(sidebar).toHaveClass(/is-collapsed/);
    expect(Math.abs((await icon.boundingBox()).x - before)).toBeLessThan(1);
  }
});

test('sidebar honors Reduce Motion and the drawer still navigates @responsive', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const phone = page.viewportSize().width <= 700;
  const sidebar = page.locator('#app-sidebar');
  if (phone) await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(sidebar).toHaveCSS('transition-duration', '0s');
  await sidebar.getByRole('link', { name: 'Groups', exact: false }).click();
  await expect(page.getByRole('heading', { name: 'Groups', exact: true, level: 2 })).toBeVisible();
  if (phone) await expect(sidebar).toBeHidden();
});
