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
        status: { data: { sharing: { mine: true, peer: true }, providers: ['google'], connections: [{ provider: 'google', provider_email: 'viewer@example.test' }] } },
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
  await expect(page.locator('.conversation-header')).toContainText('Meeting in progress');
  await expect(page.getByText('Reflect now', { exact: true })).toHaveCount(0);
  await expect(page.locator('.conversation-list-item').filter({ hasText: 'Peer 1' }).getByTestId('conversation-reflection-badge')).toHaveCount(0);
  await page.clock.fastForward(31 * 60000);
  await expect(card).toContainText('Did you meet?');
  await expect(page.getByRole('button', { name: 'Did you meet?' })).toBeVisible();
  await expect(card.getByRole('link')).toHaveCount(0);
  const prompt = page.getByRole('button', { name: 'Did you meet?' });
  await prompt.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(prompt).toBeVisible();
  await prompt.press('Enter');
  await dialog.getByRole('textbox').fill('I will practise the case.');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(card).toHaveCount(0);
  await expect(page.locator('.conversation-header-person')).toContainText('Waiting for their reflection');
});

test('an expired Outlook connection offers reconnect and keeps the personal copy available', async ({ page }) => {
  await page.evaluate(() => {
    window.fixture.sessions[0].scheduled_at = new Date(Date.now() + 86400000).toISOString();
    sessionStorage.setItem('ment.fixture.sessions', JSON.stringify(window.fixture.sessions));
    sessionStorage.setItem('ment.fixture.calendar', JSON.stringify({
      status: { data: { sharing: { mine: true, peer: true }, providers: ['microsoft'], connections: [{ provider: 'microsoft' }] } },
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

for (const route of ['/', '/conversations']) {
  test('failed session load can recover on ' + route + ' @responsive', async ({ page }) => {
    await page.evaluate(() => sessionStorage.setItem('ment.fixture.failGet', '/sessions'));
    await page.goto(route);
    const alert = page.getByRole('alert').filter({ hasText: 'Could not refresh your conversations' });
    await expect(alert).toBeVisible();
    await page.evaluate(() => { window.fixture.failGet = null; });
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(alert).toHaveCount(0);
    if (route === '/') await expect(page.getByText(/Needs you/).first()).toBeVisible();
    else await expect(page.getByText('Peer 1', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  });
}

test('a declined calendar connection links back to the same meeting', async ({ page }) => {
  const state = Buffer.from(JSON.stringify({ sessionId: 2, provider: 'microsoft' })).toString('base64url');
  await page.goto('/calendar/callback?state=' + state + '.fixture&error=access_denied');
  await page.getByRole('link', { name: 'Return to messages' }).click();
  await expect(page.locator('.conversation-header')).toContainText('Peer 2');
});

test('an idle inbox moves a meeting out of Scheduled at its end without an open chat', async ({ page }) => {
  await page.clock.install();
  await page.evaluate(() => {
    const session = window.fixture.sessions[0];
    session.scheduled_at = new Date(Date.now() - 60000).toISOString();
    session.duration_minutes = 30;
    sessionStorage.setItem('ment.fixture.sessions', JSON.stringify([session]));
  });
  await page.goto('/conversations?filter=scheduled');
  await expect(page.locator('.conversation-list-item')).toContainText('Meeting in progress');
  await page.clock.fastForward(30 * 60000);
  await expect(page.locator('.conversation-list-item')).toHaveCount(0);
  await expect(page.getByText('Nothing here right now.')).toBeVisible();
  await page.getByRole('button', { name: /Needs you/ }).click();
  await expect(page.getByTestId('conversation-reflection-badge')).toBeVisible();
});

test('Home opens the next scheduled chat with compact accessible meeting controls @responsive', async ({ page }) => {
  await page.evaluate(() => {
    const session = window.fixture.sessions[0];
    Object.assign(session, { scheduled_at: new Date(Date.now() + 86400000).toISOString(), route_token: 'next-chat', meeting_url: 'https://meet.google.com/example' });
    sessionStorage.setItem('ment.fixture.sessions', JSON.stringify(window.fixture.sessions));
  });
  await page.goto('/');
  const next = page.locator('.home-next');
  await expect(next).toHaveAttribute('href', '/c/next-chat');
  await expect(next).toContainText('Peer 1');
  const tint = await next.locator('.discovery-avatar').evaluate(el => getComputedStyle(el).backgroundColor);
  await next.click();
  await expect(page.locator('.conversation-header [data-slot="avatar-fallback"]')).toHaveCSS('background-color', tint);
  const step = page.getByTestId('meeting-next-step');
  await expect(step.getByRole('link', { name: 'Join meeting' })).toBeVisible();
  const calendar = step.getByRole('button', { name: 'Add to calendar' });
  if (page.viewportSize().width <= 490) {
    const reschedule = step.getByRole('button', { name: 'Change time' });
    await expect(reschedule).toBeVisible();
    expect((await calendar.boundingBox()).y).toBeCloseTo((await reschedule.boundingBox()).y, 0);
    expect((await calendar.boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
  await calendar.click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('one burst of realtime changes triggers only one refresh per inbox list', async ({ page }) => {
  await page.goto('/conversations?filter=all');
  await expect(page.locator('.conversation-list-item')).toHaveCount(3);
  await page.evaluate(() => {
    const { calls, emit } = window.fixture;
    calls.length = 0;
    for (let id = 1; id <= 10; id++) {
      emit('sessions', { id: 1 });
      emit('session_messages', { session_id: 1, id });
      emit('groups', { id: 1 });
      emit('group_messages', { group_id: 1, id });
    }
  });
  const requests = () => page.evaluate(() => ['/sessions', '/groups'].map(path =>
    window.fixture.calls.filter(call => call.method === 'get' && call.path === path).length));
  await expect.poll(requests).toEqual([1, 1]);
  await page.evaluate(() => window.fixture.emit('sessions', { id: 1 }));
  await expect.poll(requests).toEqual([2, 1]);
});

test('both participants must approve a shared invitation @responsive', async ({ page }) => {
  await page.evaluate(() => {
    window.fixture.sessions[0].scheduled_at = new Date(Date.now() + 86400000).toISOString();
    sessionStorage.setItem('ment.fixture.sessions', JSON.stringify(window.fixture.sessions));
    sessionStorage.setItem('ment.fixture.calendar', JSON.stringify({
      status: { data: { sharing: { mine: false, peer: false }, providers: ['google'], connections: [{ provider: 'google' }] } },
      set_sharing: { data: { sharing: { mine: true, peer: false } } },
    }));
  });
  await page.goto('/conversations?session=1');
  await page.getByRole('button', { name: 'Add to calendar' }).click();
  const dialog = page.getByRole('dialog');
  const send = dialog.getByRole('button', { name: /Send Google/ });
  await dialog.getByRole('button', { name: 'Allow sharing for this meeting' }).click();
  await expect(dialog).toContainText('Waiting for the other person');
  await expect(send).toHaveCount(0);
  await page.evaluate(() => { window.fixture.calendar.status.data.sharing = { mine: true, peer: true }; });
  await dialog.getByRole('button', { name: 'Refresh' }).click();
  await expect(send).toBeVisible();
});
