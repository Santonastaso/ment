import { test, expect } from './fixtures.mjs';

import { draftHomeInvite } from './journeyHelpers.mjs';

import { waitForMotion } from './journeyHelpers.mjs';

test('repeated sessions stay in one restorable conversation', async ({ page }) => {
  await page.goto('/groups');
  await page.evaluate(() => {
    const current = window.fixture.sessions.find(session => session.id === 1);
    Object.assign(current, { status: 'pending', created_at: '2026-11-10T10:00:00Z', last_activity_at: '2026-11-10T10:30:00Z' });
    window.fixture.sessions.push({
      ...current,
      id: 3,
      title: 'Earlier mentoring request',
      status: 'scheduled',
      scheduled_at: '2026-10-10T10:00:00Z',
      viewer_completed: false,
      created_at: '2026-10-10T10:00:00Z',
      last_activity_at: '2026-10-10T10:30:00Z',
    });
    window.fixture.messages['/sessions/1/messages'] = [{ id: 11, session_id: 1, sender_id: 'viewer', kind: 'message', body: 'Current session', created_at: '2026-11-10T10:30:00Z' }];
    window.fixture.messages['/sessions/3/messages'] = [{ id: 9, session_id: 3, sender_id: 'peer-1', kind: 'message', body: 'Earlier session', created_at: '2026-10-10T10:30:00Z' }];
  });

  await page.locator('nav').getByRole('link', { name: /^Messages/ }).click();
  await expect(page.locator('.conversation-list-item')).toHaveCount(3);
  await expect(page.locator('.conversation-request-card')).toHaveCount(2);
  await expect(page.getByText('Earlier session', { exact: true })).toBeVisible();
  await expect(page.locator('.conversation-message').getByText('Current session', { exact: true })).toBeVisible();
  const peerThread = page.locator('.conversation-list-item').filter({ hasText: 'Peer 1' });
  await expect(peerThread.getByTestId('conversation-reflection-badge')).toHaveText('Reflect on meeting');
  await expect(page.getByTestId('meeting-completion-banner')).toHaveCount(0);
  const headerActions = page.locator('.conversation-header-actions');
  await expect(headerActions.getByRole('button', { name: 'Request overview' })).toBeVisible();
  await expect(headerActions.getByRole('button', { name: 'Delete conversation' })).toHaveCount(0);
  const earlierRequest = page.locator('.conversation-request-card').filter({ hasText: 'Earlier mentoring request' });
  await expect(earlierRequest).toBeVisible();
  await page.getByRole('button', { name: 'Request overview' }).click();
  await page.getByRole('dialog', { name: 'Request overview' }).getByRole('button', { name: 'Reflect on an earlier meeting' }).click();
  await expect(page.getByRole('dialog')).toContainText('What is one thing you will do differently based on this conversation?');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Request overview' }).click();
  const overview = page.getByRole('dialog');
  await expect(overview.getByRole('link', { name: 'View profile' })).toBeVisible();
  await expect(overview.getByRole('button', { name: 'Archive' })).toBeVisible();
  await expect(overview.getByRole('button', { name: 'Delete conversation' })).toBeVisible();
  await overview.getByRole('button', { name: 'Delete conversation' }).click();
  const deleteDialog = page.getByRole('dialog').filter({ hasText: 'Delete this conversation from your inbox?' });
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await overview.getByRole('button', { name: 'Archive' }).click();
  await expect(page).toHaveURL(/filter=archived/);
  await expect(page.locator('.conversation-list-item').filter({ hasText: 'Peer 1' })).toBeVisible();
  await page.locator('.conversation-list-item').filter({ hasText: 'Peer 1' }).click();
  await page.getByRole('button', { name: 'Request overview' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
});

test('Eva can practice the full journey alone and open the real test conversation', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const evaId = '26ec7b71-b3eb-4be4-98be-eb6ff51ab9f3';
    const francescoId = '29ca4fa4-fa60-4693-b100-1910efd45f09';
    window.fixture.sessions = [{ ...window.fixture.sessions[0], id: 80, mentor_id: francescoId, mentee_id: evaId, status: 'cancelled' }];
    window.fixture.setUser({ ...window.fixture.user, id: evaId, role: 'student' });
  });
  const flows = page.getByRole('region', { name: 'Test a meeting end to end' });
  await expect(flows.getByText('Send a request to your test partner to begin.')).toBeVisible();
  await expect(flows.getByRole('link', { name: 'Send a request' })).toHaveAttribute('href', '/explorer');
  await expect(flows.getByRole('button', { name: 'Send practice request' })).toBeDisabled();
  await flows.getByRole('textbox', { name: 'What do you need help with?' }).fill('Finance advice');
  await flows.getByRole('textbox', { name: 'Your request message' }).fill('Can we discuss financial modelling?');
  await flows.getByRole('button', { name: 'Send practice request' }).click();
  await expect(flows.getByText('You · requester')).toHaveCount(0);
  await expect(flows.getByText('Partner · recipient')).toBeVisible();
  await expect(flows.getByText('Can we discuss financial modelling?')).toBeVisible();
  await flows.getByRole('button', { name: 'Accept request' }).click();
  const future = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  await flows.getByLabel('Suggest a date and time').fill(`${future}T14:00`);
  await flows.getByRole('button', { name: 'Send time proposal' }).click();
  await expect(flows.getByRole('button', { name: 'Partner agrees in chat; set time' })).toBeVisible();
  await flows.getByRole('button', { name: 'Partner agrees in chat; set time' }).click();
  await expect(flows.getByText(/Time set after agreement/)).toBeVisible();
  await flows.getByRole('button', { name: 'Simulate that the meeting happened' }).click();
  await expect(flows.getByRole('button', { name: 'Save your reflection' })).toBeDisabled();
  await flows.getByRole('textbox', { name: 'Your private reflection' }).fill('I will review the modelling exercise.');
  await flows.getByRole('button', { name: 'Save your reflection' }).click();
  await expect(flows.getByText('Your reflection is saved. The other person still needs to finish.')).toBeVisible();
  await flows.getByRole('button', { name: 'Complete partner reflection' }).click();
  await flows.getByRole('textbox', { name: 'Send a follow-up message' }).fill('Thanks for the conversation.');
  await flows.getByRole('button', { name: 'Send follow-up' }).click();
  await expect(flows.getByText('Both reflections are complete and your follow-up was sent. No real data changed.')).toBeVisible();
  const emailPreviews = flows.getByRole('region', { name: 'See both sides of meeting emails' });
  await emailPreviews.getByRole('button', { name: 'Send previews' }).click();
  await expect(emailPreviews.getByRole('status')).toContainText('1 preview email(s) sent to tester@essec.edu.');
  await emailPreviews.getByLabel('Email event').selectOption('cancelled');
  await emailPreviews.getByRole('button', { name: 'Send previews' }).click();
  await expect(emailPreviews.getByRole('status')).toContainText('2 preview email(s) sent to tester@essec.edu.');
  expect(await page.evaluate(() => window.fixture.emailPreviewRequests)).toEqual(['request', 'cancelled']);
  expect(await page.evaluate(() => window.fixture.calls.filter(call => call.method !== 'get' && (call.path === '/sessions' || call.path.startsWith('/sessions/'))))).toEqual([]);
  await flows.getByRole('button', { name: 'Start again' }).click();
  await expect(flows.getByRole('button', { name: 'Send practice request' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(flows.getByRole('textbox', { name: 'What do you need help with?' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await flows.getByRole('link', { name: 'Test a group' }).click();
  await expect(page.getByRole('heading', { name: 'Groups', level: 2 })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.evaluate(() => { window.fixture.sessions[0].status = 'pending'; });
  await flows.getByRole('button', { name: 'Refresh status' }).click();
  await expect(flows.getByRole('link', { name: 'Open meeting chat' })).toHaveAttribute('href', '/conversations?session=80');
});

test('a removed conversation link never opens another person\'s thread', async ({ page }) => {
  await page.goto('/groups');
  await page.evaluate(() => {
    sessionStorage.setItem('ment.fixture.sessions', JSON.stringify(window.fixture.sessions.filter(session => session.id !== 1)));
  });
  await page.goto('/conversations?session=1');
  await expect(page).toHaveURL(/\/conversations\?session=1$/);
  await expect(page.getByText('Choose a conversation')).toBeVisible();
  await expect(page.locator('.conversation-header')).toHaveCount(0);
  await page.goto('/conversations?session=not-a-session');
  await expect(page).toHaveURL(/\/conversations\?session=not-a-session$/);
  await expect(page.getByText('Choose a conversation')).toBeVisible();
  await expect(page.locator('.conversation-header')).toHaveCount(0);
});

test('deleting a conversation removes only the viewer\'s inbox copy', async ({ page }) => {
  await page.goto('/conversations?session=1');
  await expect(page.locator('.conversation-header strong')).toHaveText('Peer 1');
  await page.getByRole('button', { name: 'Request overview' }).click();
  await page.getByRole('dialog', { name: 'Request overview' }).getByRole('button', { name: 'Delete conversation' }).click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Delete this conversation from your inbox?' });
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('Choose a conversation')).toBeVisible();
  await expect(page.locator('.conversation-list-item').filter({ hasText: 'Peer 1' })).toHaveCount(0);
  await expect(page.locator('.conversation-list-item').filter({ hasText: 'Peer 2' })).toHaveCount(1);
  expect(await page.evaluate(() => window.fixture.sessions.some(session => session.id === 1))).toBe(true);
  expect(await page.evaluate(() => window.fixture.calls.some(call => call.method === 'delete' && call.path === '/sessions/1/delete'))).toBe(true);
});

test('Messages mixes active groups into recent conversations and keeps Italian filters even', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.fixture.sessions[0].updated_at = '2026-11-15T10:00:00Z';
    window.fixture.sessions[1].updated_at = '2026-11-13T10:00:00Z';
    window.fixture.groups[0].latest_message_at = '2026-11-16T10:00:00Z';
  });
  await page.locator('.app-sidebar a[href="/conversations"]').click();
  await expect(page.locator('.conversation-list-item')).toHaveCount(3);
  const names = await page.locator('.conversation-list-item strong').allTextContents();
  expect(names.slice(0, 3)).toEqual(['Test Group', 'Peer 1', 'Peer 2']);
  await page.locator('.app-sidebar').getByRole('button', { name: 'Viewer Student' }).click();
  await page.getByTestId('lang-it').click();
  const widths = await page.locator('.conversation-filters button:not(.conversation-more-filter)').evaluateAll(buttons =>
    buttons.map(button => Math.round(button.getBoundingClientRect().width)));
  expect(new Set(widths).size).toBe(1);
  await expect(page.getByRole('button', { name: /Da gestire/ })).toBeVisible();
  await page.getByRole('button', { name: 'Altri filtri' }).click();
  await expect(page.getByRole('button', { name: /In programma/ })).toBeVisible();
});

test('Desktop sidebar stays usable and Messages keeps one inbox', async ({ page }) => {
  await page.goto('/conversations?session=1');
  await expect(page.locator('.conversation-messages')).toBeVisible();
  await waitForMotion(page);
  expect(await page.locator('main').evaluate(element => element.scrollHeight <= element.clientHeight + 1)).toBe(true);
  const sidebar = page.locator('.app-sidebar');
  const home = sidebar.getByRole('link', { name: 'Home' });
  const all = page.locator('.conversation-filters button[aria-pressed="true"]');
  const [homeBox, allBox] = await Promise.all([home.boundingBox(), all.boundingBox()]);
  expect(allBox.y).toBeCloseTo(homeBox.y, 0);
  expect(allBox.height).toBe(homeBox.height);
  expect(await all.evaluate(element => getComputedStyle(element).borderRadius)).toBe('10px');
  const centerY = async locator => {
    const box = await locator.boundingBox();
    return box.y + box.height / 2;
  };
  await expect(sidebar.getByRole('button', { name: 'Close sidebar' })).toHaveCount(2);
  await expect(sidebar.getByRole('button', { name: 'Open sidebar' })).toHaveCount(0);
  const anchorCenters = async () => {
    const boxes = await Promise.all([
      sidebar.locator('button:has-text("M") span').first().boundingBox(),
      sidebar.locator('nav a svg').first().boundingBox(),
      sidebar.locator('button[aria-haspopup="menu"] [data-slot="avatar"]').boundingBox(),
    ]);
    return boxes.map(box => box.x + box.width / 2);
  };
  const before = await anchorCenters();
  expect(await sidebar.evaluate(element => getComputedStyle(element).transitionDuration)).toBe('0.28s, 0.28s');
  await page.getByRole('button', { name: 'Close sidebar' }).last().click();
  await expect.poll(() => sidebar.evaluate(element => Math.round(element.getBoundingClientRect().width))).toBe(68);
  await expect(sidebar.getByRole('link', { name: /MENT/ })).toHaveCount(0);
  const after = await anchorCenters();
  before.forEach((center, index) => expect(after[index]).toBeCloseTo(center, 0));
  expect(Math.abs(after[0] - after[1])).toBeLessThan(3);
  expect(Math.abs(after[0] - after[2])).toBeLessThan(3);
  await sidebar.getByRole('button', { name: 'Viewer Student' }).click();
  await expect(sidebar.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect.poll(() => sidebar.evaluate(element => Math.round(element.getBoundingClientRect().width))).toBe(260);
  const rail = page.locator('.conversation-list');
  await expect(page.getByRole('button', { name: /(?:Hide|Show) message list/ })).toHaveCount(0);
  await expect(rail.getByRole('heading', { name: 'Messages' })).toBeVisible();
  await expect(rail.getByRole('button', { name: /Peer 1/ })).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await rail.evaluate(element => getComputedStyle(element.parentElement).transitionDuration)).toBe('0s');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.conversation-back')).toBeVisible();
  await page.locator('.conversation-back').click();
  await expect(rail.getByRole('heading', { name: 'Messages' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('a proposed time is checked again before sending a request', async ({ page }) => {
  await page.goto('/explorer');
  await page.getByRole('button', { name: 'Request session' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Request session' });
  await expect(dialog.getByText('1 / 4')).toBeVisible();
  await expect(dialog.getByText('Peer Mentor', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Financial Analyst' })).toBeVisible();
  await expect(dialog.getByText('Availability and request limits are checked again when you send.')).toHaveCount(0);
  await expect(dialog.getByText(/Pick one or more topics from .*strengths/)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Skip' }).click();
  await expect(dialog.getByText('2 / 4')).toBeVisible();
  await expect(dialog.getByText('What would you like to talk about?')).toBeVisible();
  expect(await dialog.getByRole('textbox').evaluate(element => getComputedStyle(element).borderRadius)).toBe('10px');
  expect(await dialog.getByRole('button', { name: 'One-off conversation' }).evaluate(element => getComputedStyle(element).textAlign)).toBe('center');
  await dialog.getByRole('textbox').fill('How can I improve my project planning?');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByRole('button', { name: 'Suggest a time', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Tomorrow' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'In 3 days' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Next week' })).toHaveCount(0);
  const dateField = dialog.getByRole('textbox', { name: 'Date' });
  const timeField = dialog.getByRole('combobox', { name: 'Time' });
  expect(await dateField.evaluate(element => getComputedStyle(element).textAlign)).toBe('center');
  expect(await timeField.evaluate(element => getComputedStyle(element).borderRadius)).toBe('10px');
  expect((await timeField.boundingBox()).width).toBeLessThan(200);
  await dialog.getByRole('button', { name: 'Review request' }).click();
  await expect(dialog.getByText('Review your request')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Ongoing support' })).toHaveCount(0);
  await expect(dialog.getByText('Nothing is sent until you confirm below.')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: /^Edit / })).toHaveCount(2);
  await expect(dialog.getByText('Drafted with AI. Review and edit it before sending.')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.screenshot({ path: test.info().outputPath('request-review-phone.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await expect(dialog.getByRole('button', { name: 'Confirm and send' })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(new Date(now + 40 * 60 * 1000));
  await dialog.getByRole('button', { name: 'Confirm and send' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Choose a date and time at least one hour from now.');
  await expect(dialog.getByText('3 / 4')).toBeVisible();
  expect(await page.evaluate(() => window.fixture.calls.some(call => call.method === 'post' && call.path === '/sessions'))).toBe(false);
});

test('Messages count sits beside its heading', async ({ page }) => {
  await page.goto('/conversations?session=1');
  const rail = page.locator('.conversation-list');
  const heading = page.locator('.conversation-list-heading');
  await expect(heading.locator('h1')).toHaveText('Messages');
  await expect(heading.locator('.conversation-list-count')).toHaveText('3');
  expect((await heading.boundingBox()).x - (await rail.boundingBox()).x).toBeGreaterThanOrEqual(23);
  expect((await page.locator('.conversation-list-item').first().boundingBox()).x - (await rail.boundingBox()).x).toBeGreaterThanOrEqual(13.5);
  const gap = await heading.evaluate(element => {
    const title = element.querySelector('h1').getBoundingClientRect();
    const count = element.querySelector('.conversation-list-count').getBoundingClientRect();
    return count.left - title.right;
  });
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(12);
});

test('Messages shows chat skeleton rows until sessions and groups load', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('discovery-ai-note')).toBeVisible();
  await expect(page.locator('.discovery-home-skeleton')).toHaveCount(0);
  await page.evaluate(() => {
    window.fixture.holdLoads = ['/sessions', '/groups'];
    window.fixture.heldLoadStartedAt = [];
    // Measure DOM changes inside the browser; tool round trips can be slow on
    // a busy workstation without reflecting any delay in the actual render.
    const observer = new MutationObserver(() => {
      if (!window.fixture.skeletonShownAt && document.querySelector('.conversation-list-skeleton')) window.fixture.skeletonShownAt = Date.now();
      if (window.fixture.releasedLoadAt && document.querySelector('.conversation-list-item')) {
        window.fixture.rowsShownAt = Date.now(); observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await page.locator('nav').getByRole('link', { name: /^Messages/ }).click();

  const skeleton = page.locator('.conversation-list-skeleton');
  try {
    await page.waitForFunction(() => window.fixture.pendingLoads.length >= 2);
    await expect(skeleton).toBeVisible();
    await expect(skeleton.locator('.conversation-list-skeleton-row')).toHaveCount(7);
    await expect(page.locator('.conversation-list-item')).toHaveCount(0);
    await expect(page.locator('.conversation-thread-skeleton')).toHaveCount(0);
    await expect(page.locator('.conversation-thread-pending')).toBeVisible();
    expect(await page.evaluate(() => window.fixture.skeletonShownAt - Math.min(...window.fixture.heldLoadStartedAt))).toBeLessThan(900);
  } finally {
    await page.evaluate(() => {
      window.fixture.holdLoads = [];
      window.fixture.releasedLoadAt = Date.now();
      window.fixture.pendingLoads.splice(0).forEach(resolve => resolve());
    });
  }
  await expect(skeleton).toHaveCount(0);
  await expect(page.locator('.conversation-list-item')).toHaveCount(3);
  await expect(page.locator('.conversation-list-item').first()).toContainText('Peer 1');
  expect(await page.evaluate(() => window.fixture.rowsShownAt - window.fixture.releasedLoadAt)).toBeLessThan(900);
});

test('delayed direct and group sends cannot corrupt another thread', async ({ page }) => {
  await page.goto('/conversations?session=1');
  await page.evaluate(() => { window.fixture.delaySends = true; });
  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  for (const [thread, endpoint, body] of [['Peer 1', '/sessions/1/messages', 'Sent from A'], ['Test Group', '/groups/1/messages', 'Group message']]) {
    await page.getByRole('button', { name: new RegExp(thread) }).click();
    await expect(page.locator('.conversation-header strong')).toHaveText(thread);
    await composer.fill(body);
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await page.getByRole('button', { name: /Peer 2/ }).click();
    await expect(page.locator('.conversation-header strong')).toHaveText('Peer 2');
    await composer.fill('Draft for B');
    await page.evaluate(() => window.fixture.pending.shift()());
    await expect.poll(() => page.evaluate(endpoint => window.fixture.messages[endpoint]?.length, endpoint)).toBe(1);
    await expect(composer).toHaveValue('Draft for B');
    await expect(page.locator('.conversation-messages').getByText(body, { exact: true })).toHaveCount(0);
  }
});

test('groups, unread badges and mobile back navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/groups');
  await page.getByRole('button', { name: 'Create a group', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Group name' }).fill('New Group');
  await dialog.getByRole('textbox', { name: 'Description', exact: true }).fill('Fixture group');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  const manager = page.getByRole('dialog', { name: /Manage members/ });
  await expect(manager).toBeVisible();
  await expect(manager.getByText('Viewer Student')).toBeVisible();
  await manager.getByRole('textbox', { name: 'Find a person' }).fill('Peer');
  await manager.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(manager.getByText('Peer Mentor')).toBeVisible();
  await expect(manager.getByText('2 members')).toBeVisible();
  await manager.press('Escape');
  await expect(manager).toBeHidden();
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.locator('nav').getByRole('link', { name: /^Messages/ }).click();
  await expect(page).toHaveURL(/\/conversations$/);
  await expect(page.locator('.conversation-composer')).toHaveCount(0);
  const group = page.getByRole('button', { name: /Test Group/ });
  await expect(group.getByLabel('2 unread messages')).toBeVisible();
  await group.click();
  await expect(page.locator('.conversation-header strong')).toHaveText('Test Group');
  await page.locator('.conversation-header').getByRole('button', { name: 'Group info' }).click();
  const groupInfo = page.getByRole('dialog', { name: 'Test Group' });
  await expect(groupInfo.getByText('3 members')).toBeVisible();
  await expect(groupInfo.getByText('Peer Mentor')).toBeVisible();
  await expect(groupInfo.getByText('Another Member')).toBeVisible();
  await groupInfo.press('Escape');
  await expect(groupInfo).toBeHidden();
  await expect(group.getByLabel('2 unread messages')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Mobile group message');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.locator('.conversation-message').getByText('Mobile group message', { exact: true })).toBeVisible();
  await expect(page.locator('.conversation-message time')).toHaveText(/^\d{2}:\d{2}$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('button', { name: /New Group/ })).toBeVisible();
  await page.getByRole('button', { name: /Test Group/ }).click();
  await page.getByRole('button', { name: 'Group info' }).click();
  await page.getByRole('button', { name: 'Manage members', exact: true }).click();
  await expect(page.getByRole('dialog', { name: /Manage members.*Test Group/ })).toBeVisible();
});

test('failed send preserves the draft and can be retried', async ({ page }) => {
  await page.goto('/conversations?session=1');
  await page.evaluate(() => { window.fixture.failNext = '/sessions/1/messages'; });
  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  await composer.fill('Keep my message');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(composer).toHaveValue('Keep my message');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.locator('.conversation-message').getByText('Keep my message', { exact: true })).toBeVisible();
  await expect(composer).toHaveValue('');
});

test('a lost send response does not duplicate a message on retry or reload', async ({ page }) => {
  await page.goto('/conversations?session=1');
  await page.evaluate(() => { window.fixture.failAfterCommit = '/sessions/1/messages'; });
  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  await composer.fill('Exactly once');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(composer).toHaveValue('Exactly once');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(composer).toHaveValue('');
  expect(await page.evaluate(() => window.fixture.messages['/sessions/1/messages'].filter(row => row.body === 'Exactly once').length)).toBe(1);
  await page.reload();
  await expect(page.locator('.conversation-messages').getByText('Exactly once')).toHaveCount(1);
  await expect(composer).toHaveValue('');
});

test('a lost send response is reconciled after reload', async ({ page }) => {
  await page.goto('/conversations?session=1');
  await page.evaluate(() => { window.fixture.failAfterCommit = '/sessions/1/messages'; });
  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  await composer.fill('Already delivered');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.reload();
  await expect(page.locator('.conversation-messages').getByText('Already delivered')).toHaveCount(1);
  await expect(composer).toHaveValue('');
});

test('hidden chat stays unread until returning to it', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }));
  await page.getByRole('link', { name: 'Messages' }).click();
  await expect(page.locator('.conversation-thread')).toHaveAttribute('aria-busy', 'false');
  const reads = () => page.evaluate(() => window.fixture.calls.filter(call => call.path.endsWith('/read')).length);
  expect(await reads()).toBe(0);
  await page.evaluate(() => {
    delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(reads).toBe(1);
});

test('failed message history does not mark the chat read', async ({ page }) => {
  await page.goto('/conversations?session=1');
  await page.evaluate(() => { window.fixture.failGet = '/sessions/2/messages'; });
  await page.locator('.conversation-list-item').filter({ hasText: 'Peer 2' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(await page.evaluate(() => window.fixture.calls.some(call => call.path === '/sessions/2/read'))).toBe(false);
  await page.evaluate(() => { window.fixture.failGet = null; });
  await page.getByRole('alert').getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.fixture.calls.some(call => call.path === '/sessions/2/read'))).toBe(true);
});

test('chat rail previews the latest message after send and reload', async ({ page }) => {
  await page.goto('/conversations?session=1');
  const direct = page.locator('.conversation-list-item').filter({ hasText: 'Peer 1' });
  await expect(direct.locator('small')).toHaveText('Meeting 1');
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('The newest direct reply');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(direct.locator('small')).toHaveText('The newest direct reply');
  await page.reload();
  await expect(direct.locator('small')).toHaveText('The newest direct reply');
  const group = page.locator('.conversation-list-item').filter({ hasText: 'Test Group' });
  await group.click();
  await expect(page.locator('.conversation-header strong')).toHaveText('Test Group');
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('The newest group reply');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(group.locator('small')).toHaveText('The newest group reply');
  await page.reload();
  await expect(group.locator('small')).toHaveText('The newest group reply');
});

test('a closed request offers a fresh request from the chat', async ({ page }) => {
  await page.goto('/conversations?session=1');
  await page.evaluate(() => { window.fixture.sessions[0].status = 'cancelled'; window.dispatchEvent(new Event('focus')); });
  const trigger = page.getByRole('button', { name: 'Request overview' });
  await trigger.click();
  const requestItem = page.getByRole('dialog', { name: 'Request overview' }).getByRole('button', { name: 'Request another session' });
  await expect(requestItem).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'View profile' })).toBeVisible();
  await requestItem.click();
  const dialog = page.getByRole('dialog', { name: 'Request session' });
  await expect(dialog).toBeVisible();
});

test('chat composer grows for multiline drafts and Enter sends', async ({ page }) => {
  await page.goto('/conversations?session=1');
  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  const initialHeight = await composer.evaluate(field => field.getBoundingClientRect().height);
  await composer.fill('First line\nSecond line\nThird line');
  expect(await composer.evaluate(field => field.getBoundingClientRect().height)).toBeGreaterThan(initialHeight);
  await composer.press('Shift+Enter');
  await expect(composer).toHaveValue('First line\nSecond line\nThird line\n');
  await composer.press('Enter');
  await expect(page.locator('.conversation-messages').getByText('First line')).toBeVisible();
  await expect(composer).toHaveValue('');
});

test('sent message is still visible after a full reload', async ({ page }) => {
  await page.goto('/conversations?session=1');
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('This must survive reload');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.locator('.conversation-messages').getByText('This must survive reload')).toBeVisible();
  await page.reload();
  await expect(page.locator('.conversation-messages').getByText('This must survive reload')).toBeVisible();
});

test('chat groups messages by local day and shows only clock times', async ({ page }) => {
  await page.addInitScript(() => {
    window.fixture.sessions[0].created_at = '2026-01-01T09:00:00Z';
    window.fixture.messages['/sessions/1/messages'] = [
      { id: 1, sender_id: 'viewer', kind: 'message', body: 'First day', created_at: '2026-01-01T10:00:00Z' },
      { id: 2, sender_id: 'peer-1', kind: 'message', body: 'Second day', created_at: '2026-01-02T10:00:00Z' },
      { id: 3, sender_id: 'viewer', kind: 'system', body: 'Request accepted.', created_at: '2026-01-02T11:00:00Z' },
    ];
    window.fixture.messages['/groups/1/messages'] = [
      { id: 4, sender_id: 'viewer', sender_name: 'Viewer Student', body: 'Group day one', created_at: '2026-01-01T10:00:00Z' },
      { id: 5, sender_id: 'peer', sender_name: 'Peer Mentor', body: 'Group day two', created_at: '2026-01-02T10:00:00Z' },
    ];
  });
  await page.goto('/conversations?session=1');
  const timeline = page.locator('.conversation-messages');
  await expect(timeline.locator('.conversation-day')).toHaveCount(2);
  expect(await timeline.locator('.conversation-day time').evaluateAll(items => items.map(item => item.dateTime))).toEqual(['2026-01-01', '2026-01-02']);
  await expect(timeline.locator('.conversation-request-card time')).toHaveText(/^\d{2}:\d{2}$/);
  await expect(timeline.locator('.conversation-message time')).toHaveText([/^\d{2}:\d{2}$/, /^\d{2}:\d{2}$/]);
  await expect(timeline.locator('.conversation-event time')).toHaveText(/^\d{2}:\d{2}$/);
  await page.getByRole('button', { name: /Test Group/ }).click();
  await expect(timeline.locator('.conversation-day')).toHaveCount(2);
  await expect(timeline.locator('.conversation-message time')).toHaveText([/^\d{2}:\d{2}$/, /^\d{2}:\d{2}$/]);
});

test('a second request from the same conversation is sent, not refused', async ({ page }) => {
  const invite = await draftHomeInvite(page);
  await invite.send.click();
  await expect(page.getByRole('link', { name: 'Open chat', exact: true })).toBeVisible();
  // The chat stays open after sending: ask again there and write to someone from the new results.
  const composer = page.getByRole('textbox', { name: 'Describe who could help' });
  await composer.fill('Financial modelling');
  await composer.press('Enter');
  await page.getByRole('button', { name: 'Choose Peer Mentor' }).last().click();
  await page.getByTestId('discovery-motivation-skip').click();
  await invite.draft.fill('A second request.');
  await invite.send.click();
  await expect.poll(invite.created).toBe(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
  const posts = await invite.posts();
  // The search belongs to the first request; the second goes on its own.
  expect(posts.map(post => post.thread_id)).toEqual(['thread', undefined]);
});

test('reopening a search shows the message that was sent, not the draft before it was edited', async ({ page }) => {
  const invite = await draftHomeInvite(page);
  const generated = await invite.draft.inputValue();
  await invite.draft.fill('My own wording, edited before sending.');
  await invite.send.click();
  await expect(page.getByRole('link', { name: 'Open chat', exact: true })).toBeVisible();
  // The saved search still holds the generated draft; the request holds what was sent.
  await page.evaluate(() => { window.fixture.threadDraft = true; history.pushState({}, '', '/?thread=thread'); dispatchEvent(new PopStateEvent('popstate')); });
  const reopened = page.getByRole('textbox', { name: 'Suggested draft' });
  await expect(reopened).toHaveValue('My own wording, edited before sending.');
  expect(generated).not.toBe('My own wording, edited before sending.');
  await expect(page.getByText('Request sent to Peer.')).toBeVisible();
});

test('members are told the chat is an AI, and can download their own data', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('discovery-ai-note')).toHaveText(/AI assistant and can make mistakes/);
  await page.goto('/profile?tab=data');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-my-data').click()]);
  expect(download.suggestedFilename()).toMatch(/^ment-data-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(await download.failure()).toBeNull();
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const lines = Buffer.concat(chunks).toString('utf8').split('\r\n');
  expect(lines.slice(0, 3)).toEqual(['\uFEFFSection,Item,Field,Value', 'export,,format,ment-export-1', 'profile,,id,viewer']);
});
