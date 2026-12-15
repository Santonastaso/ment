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
  test(`Sender can edit and unsend a ${type} message and the tombstone persists @responsive`, async ({ page }) => {
    await page.goto(route);
    const composer = page.getByRole('textbox', { name: 'Message', exact: true });
    await composer.fill('Fixture message to remove');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    const bubble = page.locator('button.conversation-message').filter({ hasText: 'Fixture message' });
    const confirm = page.getByRole('dialog', { name: 'Delete this message for everyone?' });
    const unsend = page.getByRole('menuitem', { name: 'Delete' });
    await expect(bubble.locator('svg')).toHaveCount(0);
    if (test.info().project.name === 'phone-webkit') await bubble.tap();
    else await bubble.click();
    await expect(unsend).toBeVisible();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    const edit = page.getByRole('dialog', { name: 'Edit message' });
    const draft = edit.getByRole('textbox');
    await expect(draft).toHaveValue('Fixture message to remove');
    await draft.fill('  ');
    await expect(edit.getByRole('button', { name: 'Save' })).toBeDisabled();
    await draft.fill('Fixture message corrected');
    await edit.getByRole('button', { name: 'Save' }).click();
    await expect(bubble).toContainText('Fixture message corrected');
    await page.reload();
    await expect(bubble).toContainText('Edited');
    await expect(bubble).toContainText('Fixture message corrected');
    await bubble.click();
    await unsend.click();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(bubble).toBeVisible();
    await bubble.press('Enter');
    await unsend.click();
    await confirm.getByRole('button', { name: 'Delete' }).click();
    await expect(page.locator('.conversation-messages').getByText('Message deleted.', { exact: true })).toBeVisible();
    await expect(bubble).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.conversation-messages').getByText('Message deleted.', { exact: true })).toBeVisible();
    await expect(page.locator('.conversation-message').filter({ hasText: 'Message deleted.' }).getByRole('button')).toHaveCount(0);
    // Refreshing the inbox after the tombstone must not surface the old preview.
    await page.goto('/conversations?filter=all');
    const latest = page.locator('.conversation-list-item').filter({ hasText: 'Message deleted.' });
    await expect(latest).toHaveCount(1);
    await expect(page.locator('.conversation-list-item').filter({ hasText: 'Fixture message' })).toHaveCount(0);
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

test('Only the sender can edit and a failed save keeps both drafts @responsive', async ({ page }) => {
  await page.addInitScript(() => {
    window.fixture.messages['/sessions/1/messages'] = [
      { id: 2, kind: 'message', body: 'Their message', sender_id: 'peer-1', created_at: new Date().toISOString() },
      { id: 3, kind: 'message', body: 'My message', sender_id: 'viewer', created_at: new Date().toISOString() },
    ];
    window.fixture.failPut = '/sessions/1/messages/3';
  });
  await page.goto('/conversations?session=1');
  const incoming = page.locator('.conversation-message').filter({ hasText: 'Their message' });
  await incoming.click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  await composer.fill('Another thought');
  const mine = page.locator('.conversation-message').filter({ hasText: 'My message' });
  await mine.click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit message' });
  await dialog.getByRole('textbox').fill('Revised message');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveValue('Revised message');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(mine).toBeVisible();
  await expect(composer).toHaveValue('Another thought');
});
