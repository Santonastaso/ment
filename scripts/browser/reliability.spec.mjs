import { test, expect } from './fixtures.mjs';

test('career removal asks for confirmation and removes only the selected entry @responsive', async ({ page }) => {
  await page.addInitScript(() => {
    window.fixture.profile = { ...window.fixture.user, skills: [], career: [
      { id: 7, role: 'Data analyst', department: 'Finance', company: 'Ment' },
      { id: 8, role: 'Product intern', department: 'Product', company: 'Example' },
    ] };
  });
  await page.goto('/profile');
  await page.getByRole('tab', { name: 'Experience' }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await page.locator('input[value="Data analyst"]').fill('Analytics lead');
  await page.getByRole('tab', { name: 'Overview' }).click();
  await page.getByRole('tab', { name: 'Experience' }).click();
  await expect(page.locator('input[value="Analytics lead"]')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  const remove = page.getByRole('button', { name: 'Remove', exact: true }).first();
  await remove.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Remove', exact: true })).toHaveCount(2);
  await remove.click();
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('button', { name: 'Remove', exact: true })).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => window.fixture.profile.career.length)).toBe(1);
});

for (const kind of ['session', 'group']) {
  test(`${kind} reconnect fills missing pages before acknowledging the newest message @responsive`, async ({ page }) => {
    const path = `/${kind}s/1/messages`;
    await page.addInitScript(key => {
      window.fixture.pageMessages = true;
      window.fixture.messages[key] = [{ id: 1, sender_id: 'peer', body: 'First message', kind: 'message', created_at: '2026-01-01' }];
    }, path);
    await page.goto('/conversations?' + kind + '=1');
    const history = page.locator('.conversation-messages');
    await expect(history.getByText('First message')).toBeVisible();
    await page.evaluate(key => {
      const rows = window.fixture.messages[key];
      for (let id = 2; id <= 62; id++) rows.push({ ...rows[0], id, body: 'Incoming ' + id, created_at: new Date(Date.UTC(2026, 0, 1, 1, 0, id)).toISOString() });
      window.dispatchEvent(new Event('focus'));
    }, path);
    await expect(history.getByText('Incoming 2', { exact: true })).toBeVisible();
    await expect(history.locator('.conversation-message')).toHaveCount(62);
    await expect.poll(() => page.evaluate(() => window.fixture.calls.filter(c => c.path.endsWith('/read')).at(-1)?.body.message_id)).toBe(62);
  });
}

test('failed logout stays on the page and offers a retry', async ({ page }) => {
  await page.addInitScript(() => { window.fixture.failLogout = true; });
  await page.goto('/profile');
  await page.locator('.app-sidebar button[aria-haspopup="menu"]').last().click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('alert')).toContainText('still signed in');
  await expect(page).toHaveURL(/\/profile$/);
  await page.evaluate(() => { window.fixture.failLogout = false; });
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
});

test('expired incoming suggestion asks for a new time @responsive', async ({ page }) => {
  await page.addInitScript(() => {
    const session = window.fixture.sessions[0];
    Object.assign(session, { status: 'scheduled', scheduled_at: null,
      proposed_time_by: session.mentor_id === window.fixture.user.id ? session.mentee_id : session.mentor_id,
      proposed_time_at: new Date(Date.now() - 60000).toISOString() });
  });
  await page.goto('/conversations?session=1');
  await expect(page.getByTestId('meeting-next-step')).toContainText('That time has passed.');
  await expect(page.getByRole('button', { name: 'Set meeting time' })).toBeVisible();
  await expect(page.getByText('Confirm proposed time')).toHaveCount(0);
});
