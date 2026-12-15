import { test, expect } from './fixtures.mjs';

test('Explorer names applied filters and clears a no-results search @responsive', async ({ page }) => {
  await page.addInitScript(() => { window.fixture.strictDirectoryEmpty = true; });
  await page.goto('/explorer?q=unlikely-fixture-keyword&persona=alumnus&language=fr');
  const summary = page.getByRole('group', { name: 'Applied filters' });
  await expect(summary).toContainText('Who: Alumni');
  await expect(summary).toContainText('Languages: French');
  await expect(summary).toContainText('unlikely-fixture-keyword');
  await expect(page.getByText('No people match these filters')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(page).toHaveURL(/\/explorer$/);
  await expect(summary).toHaveCount(0);
  await expect(page.locator('.directory-results .person-row-name').first()).toBeVisible();
});

test('Chat can insert an emoji without sending or discarding the message @responsive', async ({ page }) => {
  await page.goto('/conversations?session=1');
  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  await composer.fill('Hi  there');
  await composer.evaluate(element => element.setSelectionRange(3, 3));
  await page.getByRole('button', { name: 'Meeting actions' }).click();
  await page.getByRole('menuitem', { name: 'Add emoji' }).click();
  await page.getByRole('dialog', { name: 'Add emoji' }).getByRole('button', { name: '😊' }).click();
  await expect(composer).toHaveValue('Hi 😊 there');
  await expect(composer).toBeFocused();
  await expect(page.locator('.conversation-messages').getByText('Hi 😊 there')).toHaveCount(0);
});

for (const [type, route] of [['session', '/conversations?session=1'], ['group', '/conversations?group=1']]) {
  test(`Sender can unsend a ${type} message and the tombstone persists @responsive`, async ({ page }) => {
    await page.goto(route);
    const composer = page.getByRole('textbox', { name: 'Message', exact: true });
    await composer.fill('Fixture message to remove');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    const bubble = page.locator('.conversation-message').filter({ hasText: 'Fixture message to remove' });
    const confirm = page.getByRole('dialog', { name: 'Unsend this message?' });
    const actions = bubble.getByRole('button', { name: 'Message actions' });
    const unsend = page.getByRole('menuitem', { name: 'Unsend message' });
    await expect(bubble.getByRole('button', { name: 'Unsend message' })).toHaveCount(0);
    if (test.info().project.name === 'phone-webkit') {
      const touch = { pointerType: 'touch', isPrimary: true, clientX: 80, clientY: 100 };
      await bubble.dispatchEvent('pointerdown', touch);
      await bubble.dispatchEvent('pointermove', { ...touch, clientY: 130 });
      await page.waitForTimeout(550);
      await expect(unsend).toHaveCount(0);
      await bubble.dispatchEvent('pointerdown', touch);
      await expect(unsend).toBeVisible();
      await bubble.dispatchEvent('pointerup', touch);
    } else {
      await bubble.locator('p').dblclick();
    }
    await unsend.click();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(bubble).toBeVisible();
    await actions.press('Enter');
    await unsend.click();
    await confirm.getByRole('button', { name: 'Unsend message' }).click();
    await expect(page.locator('.conversation-messages').getByText('Message deleted.', { exact: true })).toBeVisible();
    await expect(bubble).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.conversation-messages').getByText('Message deleted.', { exact: true })).toBeVisible();
    await expect(page.locator('.conversation-message').filter({ hasText: 'Message deleted.' }).getByRole('button')).toHaveCount(0);
    // Refreshing the inbox after the tombstone must not surface the old preview.
    await page.goto('/conversations?filter=all');
    const latest = page.locator('.conversation-list-item').filter({ hasText: 'Message deleted.' });
    await expect(latest).toHaveCount(1);
    await expect(page.locator('.conversation-list-item').filter({ hasText: 'Fixture message to remove' })).toHaveCount(0);
  });
}

test('Request notification remains legible in both color schemes @responsive', async ({ page }) => {
  const { messageFor } = await import('../../supabase/functions/_shared/notification-content.mjs');
  const email = messageFor('session_request_received', { session_id: 42 }, 'https://example.test', 'abcdefghijklmnop');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setContent(email.html);
  const action = page.getByRole('link', { name: 'View the request' });
  await expect(action).toHaveCSS('background-color', 'rgb(116, 35, 63)');
  await expect(action).toHaveCSS('color', 'rgb(255, 255, 255)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(action).toHaveCSS('background-color', 'rgb(243, 233, 237)');
  await expect(action).toHaveCSS('color', 'rgb(33, 31, 33)');
  await expect(action).toHaveAttribute('href', 'https://example.test/c/abcdefghijklmnop');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
});

test('A saved AI draft wraps at phone width without clipping its text @responsive', async ({ page }) => {
  await page.addInitScript(() => { window.fixture.threadDraft = true; });
  await page.goto('/?thread=thread');
  const draft = page.getByRole('textbox', { name: 'Suggested draft', exact: true });
  await expect(draft).toHaveValue('Hi Peer, a drafted invite.');
  const text = 'Hello, here is the link you asked about: https://example.test/' + 'longpath'.repeat(30);
  await draft.fill(text);
  await expect(draft).toHaveValue(text);
  const result = await draft.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return { left: bounds.left, right: bounds.right, viewport: innerWidth, overflow: element.scrollWidth - element.clientWidth };
  });
  expect(result.left).toBeGreaterThanOrEqual(0);
  expect(result.right).toBeLessThanOrEqual(result.viewport);
  expect(result.overflow).toBeLessThanOrEqual(1);
});

test.describe('Touch message actions', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 760 } });

  test('lifting a finger after a long press keeps the menu usable', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Native touch dispatch uses Chromium DevTools');
    await page.goto('/conversations?session=1');
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Sì');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    const bubble = page.locator('.conversation-message').filter({ hasText: 'Sì' });
    await expect(bubble).toBeVisible();
    await bubble.scrollIntoViewIfNeeded();
    const { x, y } = await bubble.boundingBox();
    const input = await page.context().newCDPSession(page);
    await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + 20, y: y + 16 }] });
    const unsend = page.getByRole('menuitem', { name: 'Unsend message' });
    await expect(unsend).toBeVisible();
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await unsend.tap();
    await expect(page.getByRole('dialog', { name: 'Unsend this message?' })).toBeVisible();
    await expect(bubble).toBeVisible();
  });
});
