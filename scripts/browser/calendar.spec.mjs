import { test, expect } from './fixtures.mjs';

test.beforeEach(async ({ page }) => {
  // Seed the fixture before starting the app so navigation never interrupts lazy imports.
  await page.route('**/calendar-seed', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  await page.goto('/calendar-seed');
});

test('calendar return opens the right meeting and waits for explicit send @responsive', async ({ page }) => {
  await page.evaluate(() => {
    const session = window.fixture.sessions[0];
    Object.assign(session, { scheduled_at: new Date(Date.now() + 86400000).toISOString(), route_token: 'chat-one' });
    sessionStorage.setItem('ment.fixture.sessions', JSON.stringify(window.fixture.sessions));
    sessionStorage.setItem('ment.fixture.calendar', JSON.stringify({
        exchange: { data: { connected: true } },
        status: { data: { providers: ['google'], connections: [{ provider: 'google', provider_email: 'viewer@example.test' }] } },
        create_event: { data: { join_url: 'https://meet.google.com/example', html_url: 'https://calendar.google.com/example' } },
    }));
  });
  const state = Buffer.from(JSON.stringify({ sessionId: 1, provider: 'google' })).toString('base64url');
  await page.goto('/calendar/callback?state=' + state + '.fixture&code=test');
  await expect(page).toHaveURL(/\/c\/chat-one$/);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('viewer@example.test');
  expect(await page.evaluate(() => window.fixture.calendarCalls.filter(x => x !== 'status'))).toEqual(['exchange']);
  await dialog.getByRole('button', { name: /Send Google Meet invite/ }).click();
  await expect(dialog.getByRole('status')).toContainText('Invitation sent');
  await expect(dialog.getByRole('link', { name: 'Open calendar event' })).toHaveAttribute('href', 'https://calendar.google.com/example');
  await dialog.press('Escape');
  await expect(page.getByTestId('meeting-next-step').getByRole('link', { name: 'Join meeting' })).toHaveAttribute('href', 'https://meet.google.com/example');
});

test('a participant can join during the meeting and sees reflection after it ends @responsive', async ({ page }) => {
  await page.clock.install();
  const start = Date.now() - 60000;
  await page.evaluate(start => {
    Object.assign(window.fixture.sessions[0], { scheduled_at: new Date(start).toISOString(), duration_minutes: 30, meeting_url: 'https://meet.google.com/example' });
    sessionStorage.setItem('ment.fixture.sessions', JSON.stringify(window.fixture.sessions));
  }, start);
  await page.goto('/conversations?session=1');
  const card = page.getByTestId('meeting-next-step');
  await expect(card).toContainText('Meeting in progress');
  await expect(card.getByRole('link', { name: 'Join meeting' })).toBeVisible();
  await page.clock.fastForward(31 * 60000);
  await expect(card).toContainText('Did you meet?');
  await expect(card.getByRole('link')).toHaveCount(0);
});

test('an expired Outlook connection offers reconnect and keeps the personal copy available', async ({ page }) => {
  await page.evaluate(() => {
    window.fixture.sessions[0].scheduled_at = new Date(Date.now() + 86400000).toISOString();
    sessionStorage.setItem('ment.fixture.sessions', JSON.stringify(window.fixture.sessions));
    sessionStorage.setItem('ment.fixture.calendar', JSON.stringify({
      status: { data: { providers: ['microsoft'], connections: [{ provider: 'microsoft' }] } },
      create_event: { error: { message: 'calendar_reconnect_required' } },
    }));
  });
  await page.goto('/conversations?session=1');
  await page.getByRole('button', { name: 'Add to calendar' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Send Outlook / Teams invite' }).click();
  await expect(dialog.getByRole('button', { name: 'Connect Outlook' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Download personal copy/ })).toBeEnabled();
});
