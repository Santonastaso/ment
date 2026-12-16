import { test, expect } from './fixtures.mjs';

test('Messages opens the phone inbox, but explicit chat links still open a thread @responsive', async ({ page }) => {
  const phone = page.viewportSize().width <= 700;
  await page.goto('/');
  if (phone) await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.locator('.app-sidebar a[href="/conversations"]').click();
  const list = page.locator('.conversation-list');
  const composer = page.locator('.conversation-composer');
  if (phone) {
    await expect(list.getByRole('button', { name: /Peer 1/ })).toBeVisible();
    await expect(page).toHaveURL(/\/conversations$/);
    await expect(composer).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.calls.some(call => /^\/sessions\/\d+\/messages/.test(call.path)))).toBe(false);
    await list.getByRole('button', { name: /Peer 1/ }).click();
    await expect(composer).toBeVisible();
    await page.locator('.conversation-back').click();
    await expect(list.getByRole('button', { name: /Peer 1/ })).toBeVisible();
    await expect(composer).toHaveCount(0);
    await list.getByRole('button', { name: /Test Group/ }).click();
    await expect(composer).toBeVisible();
    await expect(page.locator('.conversation-header')).toContainText('Test Group');
  } else {
    await expect(composer).toBeVisible();
  }
  await page.goto('/conversations?session=1');
  await expect(page.locator('.conversation-header')).toContainText('Peer 1');
  await expect(composer).toBeVisible();
});

test('Chat composer only offers emoji and send and keeps emoji on-screen @responsive', async ({ page }) => {
  await page.goto('/conversations?session=1');
  const composer = page.locator('.conversation-composer');
  await expect(composer.getByRole('button')).toHaveCount(2);
  const add = composer.getByRole('button', { name: 'Add emoji' });
  await expect(add).toHaveAttribute('data-variant', 'ghost');
  const size = await add.boundingBox();
  expect(size.width).toBeGreaterThanOrEqual(44);
  expect(size.height).toBeGreaterThanOrEqual(44);
  await add.click();
  const menu = page.getByRole('dialog', { name: 'Add emoji' });
  await expect(menu.getByRole('button')).toHaveCount(6);
  const box = await menu.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width + 1);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('Search history keeps titles, metadata, and delete controls readable @responsive', async ({ page }) => {
  const title = 'Find someone in Zürich who can help me prepare for an engineering leadership interview';
  await page.addInitScript(savedTitle => {
    window.fixture.savedSearches = [{ id: 'thread', title: savedTitle, archived: true, created_at: '2026-10-01T10:00:00Z' }];
  }, title);
  await page.goto('/');
  const phone = page.viewportSize().width <= 700;
  await (phone ? page.getByRole('button', { name: 'History', exact: true }) : page.locator('.discovery-history summary')).click();
  const row = page.locator('.discovery-history-row').first();
  const entry = row.getByRole('button', { name: `Resume search: ${title}` });
  const remove = row.getByRole('button', { name: `Delete search: ${title}` });
  await expect(entry).toBeInViewport();
  await expect(entry.locator('time')).toBeVisible();
  await expect(entry.getByText('Archived', { exact: true })).toBeVisible();
  const [a, b] = await Promise.all([entry.boundingBox(), remove.boundingBox()]);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + 1);
  expect(b.width).toBeGreaterThanOrEqual(44);
  expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize().width + 1);
  await remove.click();
  const dialog = page.getByRole('dialog').last();
  await expect(dialog.getByRole('button', { name: 'Delete search', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep search', exact: true }).click();
  await expect(entry).toBeVisible();
});
