import { waitForMotion } from './journeyHelpers.mjs';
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

test('career insert uses the committed row even when a profile reload would fail @responsive', async ({ page }) => {
  await page.addInitScript(() => { window.fixture.profile = { ...window.fixture.user, skills: [], career: [] }; });
  await page.goto('/profile?tab=experience');
  await page.getByRole('button', { name: /Add entry/ }).click();
  await page.getByLabel(/Role title/).fill('Risk analyst');
  await page.getByLabel(/Department/).click();
  await waitForMotion(page);
  await page.getByRole('option', { name: 'Finance', exact: true }).click();
  await waitForMotion(page);
  await page.evaluate(() => { window.fixture.refuseNext = { path: '/users/me', code: 'offline' }; });
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Risk analyst', { exact: true })).toBeVisible();
  await expect(page.getByLabel(/Role title/)).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.profile.career.length)).toBe(1);
});

test('older page failure stays in the original conversation', async ({ page }) => {
  await page.addInitScript(() => {
    const state = window.fixture;
    state.pageMessages = true;
    state.messages['/sessions/1/messages'] = Array.from({ length: 51 }, (_, i) =>
      ({ id: i + 1, body: 'Note ' + i, sender_id: 'peer-1', kind: 'message', created_at: '2026-01-01' }));
    state.holdLoads = ['/sessions/1/messages?before=2'];
    state.refuseNext = { path: state.holdLoads[0], code: 'offline' };
  });
  await page.goto('/conversations?session=1');
  await page.getByRole('button', { name: 'Load earlier messages' }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.pendingLoads.length)).toBe(1);
  await page.getByRole('button', { name: /Peer 2/ }).click();
  await expect(page).toHaveURL(/session=2|\/c\/2/);
  await page.evaluate(async () => {
    window.fixture.pendingLoads.shift()();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect(page.locator('.conversation-error')).toHaveCount(0);
});

test('feedback distinguishes load failure, retries saves and keeps concurrent updates filtered @responsive', async ({ page }) => {
  await page.addInitScript(() => {
    window.fixture.user = {
      id: 'admin', name: 'Org Admin', email: 'admin@example.test', role: 'admin', onboarding_complete: true, is_admin: true, admin_scope: 'org',
    };
    window.fixture.feedback = [1, 2].map(id => ({
      id, status: 'new', message: 'Issue ' + id, category: 'bug', created_at: '2026-01-01',
    }));
    window.fixture.feedbackOffline = true;
  });
  await page.goto('/admin?tab=feedback');
  await expect(page.getByText(/Could not load feedback/)).toBeVisible();
  await page.evaluate(() => { window.fixture.feedbackOffline = false; });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  const items = page.getByTestId('feedback-item');
  await expect(items).toHaveCount(2);
  await page.locator('#admin-panel-feedback select').first().selectOption('new');
  await expect.poll(() => page.evaluate(() => window.fixture.calls.some(c => c.path === '/admin/feedback?status=new'))).toBe(true);
  await page.evaluate(() => {
    window.fixture.failPut = '/admin/feedback/1';
    window.fixture.holdFeedback = 1;
  });
  const first = items.filter({ hasText: 'Issue 1' }).locator('select');
  await first.selectOption('resolved');
  await expect(page.getByText(/Could not update the status/)).toBeVisible();
  await first.selectOption('resolved');
  await expect(first).toBeDisabled();
  await items.last().locator('select').selectOption('reviewing');
  await expect(items).toHaveCount(1);
  await expect(first).toBeDisabled();
  await page.evaluate(() => window.fixture.resumeFeedback());
  await expect(page.getByText('No messages yet.')).toBeVisible();
});
