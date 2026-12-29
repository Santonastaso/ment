import { test, expect } from './fixtures.mjs';
test('availability rejects blank limits and keeps committed pause state @responsive', async ({ page }) => {
  await page.addInitScript(() => {
    window.fixture.capacity = { weekly_limit: 5, monthly_limit: 12, weekly_booked: 1, monthly_booked: 2 };
    window.fixture.profile = { ...window.fixture.user, skills: [], career: [] };
  });
  await page.goto('/profile?tab=availability');
  const weekly = page.getByRole('spinbutton').first();
  await weekly.fill('');
  const save = page.getByTestId('save-availability');
  await expect(save).toBeDisabled();
  await weekly.fill('3');
  await save.click();
  await expect.poll(() => page.evaluate(() => window.fixture.capacity.weekly_limit)).toBe(3);
  await page.evaluate(() => {
    window.fixture.failGet = '/users/me/skill-evidence';
  });
  const toggle = page.getByRole('switch', { name: 'Accept new requests' });
  await toggle.click();
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(await page.evaluate(() => window.fixture.profile.mentorship_paused)).toBe(true);
});
test('reflection refresh failure', async ({ page }) => {
  await page.goto('/conversations?session=1');
  await page.getByText('Did you meet?', { exact: true }).first().click();
  const d = page.getByRole('dialog');
  await d.getByRole('textbox').fill('Next step');
  await page.evaluate(() => {
    window.fixture.failGet = '/sessions';
  });
  await d.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.sessions[0].mentee_completed_at)).toBeTruthy();
  await expect(d).toBeHidden();
});
test('admin accessibility', async ({ page }) => {
  await page.addInitScript(() => {
    window.fixture.user = { ...window.fixture.user, role: 'admin', is_admin: true, admin_scope: 'org' };
    window.fixture.feedback = [{ id: 1, status: 'new', message: 'test', category: 'bug', created_at: '2026-01-01' }];
  });
  await page.goto('/admin?tab=feedback');
  await page.getByTestId('feedback-item').waitFor();
  await expect(page.getByRole('combobox', { name: 'Status of feedback 1' })).toBeVisible();
});

test('uncertain requests preserve the reviewed time and retry payload', async ({ page }) => {
  await page.goto('/explorer');
  await page.getByRole('button', { name: 'Request session' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Request session' });
  await dialog.getByRole('button', { name: 'Skip' }).click();
  await dialog.getByRole('textbox').fill('How can I improve my project planning?');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByRole('button', { name: 'Suggest a time', exact: true }).click();
  await dialog.getByRole('button', { name: 'Review request' }).click();
  await expect(dialog.getByRole('button', { name: /^Edit / })).toHaveCount(2);
  await page.evaluate(() => (window.fixture.failNext = '/sessions'));
  await dialog.getByRole('button', { name: 'Confirm and send' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  const edits = dialog.getByRole('button', { name: /^Edit / });
  await expect(edits.first()).toBeDisabled();
  await expect(edits.last()).toBeDisabled();
  await dialog.getByRole('button', { name: 'Confirm and send' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => window.fixture.calls.filter((c) => c.method === 'post' && c.path === '/sessions').length),
    )
    .toBe(2);
  const bodies = await page.evaluate(() =>
    window.fixture.calls.filter((c) => c.method === 'post' && c.path === '/sessions').map((c) => c.body),
  );
  expect(bodies[0].scheduled_at).toBeTruthy();
  expect(bodies[1]).toEqual(bodies[0]);
});
test('keyboard CV', async ({ page }) => {
  await page.addInitScript(() => (window.fixture.user.onboarding_complete = false));
  await page.goto('/onboarding');
  await page.getByRole('checkbox').check();
  await page.keyboard.press('Tab');
  await expect(page.locator('input[type=file]')).toBeFocused();
});

test('a late meeting failure stays out of the next conversation', async ({ page }) => {
  await page.addInitScript(() => {
    const { user, sessions } = window.fixture;
    Object.assign(sessions[0], {
      status: 'pending',
      scheduled_at: null,
      request_expires_at: new Date(Date.now() + 86400000).toISOString(),
      mentor: user,
      mentor_id: user.id,
      mentee: sessions[0].mentor,
      mentee_id: sessions[0].mentor_id,
    });
    window.fixture.holdPut = window.fixture.failPut = '/sessions/1';
  });
  await page.goto('/conversations?session=1');
  await page.locator('.conversation-request-card').getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof window.fixture.resumePut)).toBe('function');
  await page.locator('.conversation-list-item').filter({ hasText: 'Peer 2' }).click();
  await expect(page.locator('.conversation-header')).toContainText('Peer 2');
  await page.evaluate(() => window.fixture.resumePut());
  await expect.poll(() => page.evaluate(() => window.fixture.failPut)).toBeNull();
  await expect(page.locator('.conversation-error')).toHaveCount(0);
});
