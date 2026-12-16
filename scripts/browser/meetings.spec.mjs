import { test, expect } from './fixtures.mjs';

test('both people see the same meeting stages and each finishes their own reflection', async ({ page }) => {
  await page.goto('/groups');
  const future = new Date(Date.now() + 2 * 86400000).toISOString();
  await page.evaluate(date => {
    const session = window.fixture.sessions.find(item => item.id === 1);
    Object.assign(session, { status: 'pending', scheduled_at: date,
      request_expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
      mentor_id: 'peer-1', mentee_id: 'viewer', mentor: { id: 'peer-1', name: 'Peer 1' },
      mentee: window.fixture.user, viewer_completed: false });
  }, future);
  await page.locator('nav').getByRole('link', { name: /^Messages/ }).click();
  await page.locator('.conversation-list-item').filter({ hasText: 'Peer 1' }).click();
  const step = page.getByTestId('meeting-next-step');
  await expect(step).toContainText('Request sent');
  await expect(step).toContainText('You suggested');
  await expect(step).toContainText('It becomes a meeting only if they accept.');

  await page.evaluate(() => window.fixture.setUser({ id: 'peer-1', name: 'Peer 1', role: 'alumnus', onboarding_complete: true }));
  await page.getByRole('link', { name: 'Groups', exact: true }).click();
  await page.locator('nav').getByRole('link', { name: /^Messages/ }).click();
  await page.locator('.conversation-list-item').filter({ hasText: 'Viewer Student' }).click();
  const incoming = page.locator('.conversation-request-card');
  await expect(incoming).toContainText('Accepting confirms this time for both of you.');
  await incoming.getByRole('button', { name: 'Accept proposed time' }).click();
  await expect(step).toContainText('Meeting ·');
  await expect(step).toContainText('Meeting ·');

  await page.clock.setFixedTime(new Date(Date.now() + 3 * 86400000));
  await page.evaluate(() => window.fixture.setUser({ id: 'viewer', name: 'Viewer Student', role: 'student', onboarding_complete: true }));
  await page.getByRole('link', { name: 'Groups', exact: true }).click();
  await page.locator('nav').getByRole('link', { name: /^Messages/ }).click();
  await page.locator('.conversation-list-item').filter({ hasText: 'Peer 1' }).click();
  await expect(step).toContainText('Did you meet?');
  await expect(page.locator('.conversation-request-card .conversation-reflection-action')).toHaveCount(0);
  await step.click();
  await page.getByRole('dialog').getByRole('textbox').fill('I will follow up.');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(step).toHaveCount(0);
  await expect(page.locator('.conversation-header-person')).toContainText('Waiting for their reflection');

  await page.evaluate(() => window.fixture.setUser({ id: 'peer-1', name: 'Peer 1', role: 'alumnus', onboarding_complete: true }));
  await page.getByRole('link', { name: 'Groups', exact: true }).click();
  await page.locator('nav').getByRole('link', { name: /^Messages/ }).click();
  await page.locator('.conversation-list-item').filter({ hasText: 'Viewer Student' }).click();
  await expect(step).toContainText('Did you meet?');
  await expect(step.getByRole('button', { name: "We didn't meet" })).toHaveCount(0);
  await step.click();
  await page.getByRole('dialog').getByRole('textbox').fill('Happy to help.');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(step).toHaveCount(0);
  await expect(page.locator('.conversation-header-person')).toContainText('Meeting complete');
  expect(await page.evaluate(() => window.fixture.sessions.find(item => item.id === 1).status)).toBe('completed');
});

test('a meeting that did not happen can close without asking for a reflection', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window.fixture.sessions.find(item => item.id === 1), {
      status: 'scheduled', scheduled_at: new Date(Date.now() - 86400000).toISOString(), viewer_completed: false,
    });
  });
  await page.goto('/conversations?session=1');
  const step = page.getByTestId('meeting-next-step');
  await expect(step).toContainText('Did you meet?');
  await page.getByRole('button', { name: 'Request overview' }).click();
  await page.getByRole('dialog', { name: 'Request overview' }).getByRole('button', { name: /We didn't meet/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mark as not held' }).click();
  await expect(step).toHaveCount(0);
  await expect(page.locator('.conversation-header-person')).toContainText('Cancelled');
  expect(await page.evaluate(() => window.fixture.sessions.find(item => item.id === 1).status)).toBe('cancelled');
});

test('the Italian request flow uses clear meeting language and discloses its AI draft', async ({ page }) => {
  await page.goto('/explorer');
  await page.locator('.app-sidebar').getByRole('button', { name: 'Viewer Student' }).click();
  await page.getByTestId('lang-it').click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Richiedi un incontro' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Richiedi un incontro' });
  await expect(dialog.getByLabel('Passaggio 1 di 4')).toBeVisible();
  await expect(dialog.getByText('Peer Mentor', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Continua senza selezionare' }).click();
  await expect(dialog.getByText('Qual è la tua domanda?')).toBeVisible();
  await dialog.getByRole('textbox').fill('Come posso prepararmi per un colloquio?');
  await dialog.getByRole('button', { name: 'Avanti' }).click();
  await dialog.getByRole('button', { name: 'Controlla la richiesta' }).click();
  await expect(dialog.getByText('Bozza generata con l’IA. Rileggila e modificala prima dell’invio.')).toBeVisible();
  await expect(dialog.getByText('La richiesta verrà inviata solo dopo la conferma.')).toHaveCount(0);
});

test('Reflection log check-in starts from its reminder banner', async ({ page }) => {
  await page.goto('/profile');
  await page.evaluate(() => { window.fixture.reflectionDue = true; });
  await page.getByTestId('profile-tab-reflections').click();
  await expect(page.getByRole('button', { name: '+ Add a reflection' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Start check-in' }).click();
  const dialog = page.getByRole('dialog', { name: 'Weekly check-in' });
  await expect(dialog.getByTestId('reflection-ai-note')).toHaveText(/An AI reads your answers to suggest skills/);
  await dialog.getByRole('textbox', { name: 'What did you feel you needed support on this week?' }).fill('Practice presenting clearly.');
  await dialog.getByRole('button', { name: 'Save reflection' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Practice presenting clearly/ })).toBeVisible();
});

test('weekly check-ins and private meeting reflections have separate histories', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.fixture.reflections = [{ id: 42, created_at: '2026-01-04T10:00:00Z', support_needed: 'Weekly presentation practice', managed_well: '', applied: false, extracted_gaps: [], extracted_strengths: [] }];
    window.fixture.sessions[0] = { ...window.fixture.sessions[0], mentee_completed_at: '2026-01-02T12:00:00Z', reflection: 'The meeting helped me plan my next step.' };
  });
  await page.locator('.app-sidebar').getByRole('link', { name: 'My profile' }).click();
  await page.getByTestId('profile-tab-reflections').click();
  const weekly = page.locator('#reflection-log');
  const meetings = page.locator('#meeting-reflection-log');
  await expect(weekly.getByText('Weekly check-ins', { exact: true })).toBeVisible();
  await expect(meetings.getByText('Post-meeting reflections', { exact: true })).toBeVisible();
  await expect(weekly.getByText('Weekly presentation practice')).toBeVisible();
  await expect(meetings.getByText('The meeting helped me plan my next step.')).toBeVisible();
  await expect(weekly.getByText('The meeting helped me plan my next step.')).toHaveCount(0);
  await expect(meetings.getByText('Weekly presentation practice')).toHaveCount(0);
  await expect(meetings.getByRole('link', { name: 'Open conversation' })).toBeVisible();
});

test('pending request actions explain the follow-up gate and allow editing before a reply', async ({ page }) => {
  await page.goto('/conversations?session=1');
  await page.evaluate(() => {
    Object.assign(window.fixture.sessions[0], { status: 'pending', scheduled_at: null, pre_session_question: 'Original focus' });
    window.dispatchEvent(new Event('focus'));
  });
  await page.getByRole('button', { name: 'Request overview' }).click();
  const followUp = page.getByRole('dialog', { name: 'Request overview' }).getByRole('button', { name: /Request another session/ });
  await expect(followUp).toHaveCount(0);
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Withdraw request' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Request overview' }).getByRole('button', { name: 'Edit request' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit request' });
  await edit.getByRole('textbox', { name: 'Request title' }).fill('Revised session');
  await edit.getByRole('textbox', { name: 'What would you like to discuss?' }).fill('Revised focus');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toHaveCount(0);
  expect(await page.evaluate(() => ({ title: window.fixture.sessions[0].title, focus: window.fixture.sessions[0].pre_session_question })))
    .toEqual({ title: 'Revised session', focus: 'Revised focus' });
});

test('a past meeting shows why another request must wait for reflection', async ({ page }) => {
  await page.goto('/conversations?session=1');
  await page.getByRole('button', { name: 'Request overview' }).click();
  const followUp = page.getByRole('dialog', { name: 'Request overview' }).getByRole('button', { name: /Request another session/ });
  await expect(followUp).toHaveCount(0);
  await expect(page.getByRole('dialog')).toContainText('Add your meeting reflection first.');
  await expect(page.getByRole('dialog', { name: 'Request overview' }).getByRole('button', { name: 'Reflect now' })).toBeEnabled();
});

test('request history survives a missed reply and cancellation without reloading', async ({ page }) => {
  await page.addInitScript(() => {
    const { user, peer } = window.fixture;
    window.fixture.sessions.push({
      id: 3, status: 'pending', title: 'Supplier sourcing', pre_session_question: 'How do we find better suppliers?',
      outbound_message: 'Could we talk about suppliers?', created_at: new Date().toISOString(),
      topics: ['procurement', 'supplier research'], follow_up_intent: 'ongoing',
      mentor_id: peer.id, mentee_id: user.id, mentor: peer, mentee: user,
    });
    window.fixture.messages['/sessions/3/messages'] = [
      { id: 1, sender_id: user.id, kind: 'request', body: 'Could we talk about suppliers?', created_at: new Date().toISOString() },
      { id: 2, sender_id: peer.id, kind: 'message', body: 'Yes, happy to help.', created_at: new Date().toISOString() },
    ];
  });
  await page.goto('/conversations?session=3');
  const timeline = page.locator('.conversation-messages');
  await expect(timeline.locator('.conversation-request-card')).toContainText('Supplier sourcing');
  await expect(timeline.locator('.conversation-request-card')).toContainText('Could we talk about suppliers?');
  await expect(timeline.getByText('Yes, happy to help.')).toBeVisible();

  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Thanks, let us plan it.');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(timeline.getByText('Thanks, let us plan it.')).toBeVisible();

  await page.evaluate(() => {
    window.fixture.messages['/sessions/3/messages'].push({
      id: ++window.fixture.nextMessageId, sender_id: window.fixture.peer.id, kind: 'message', body: 'I have a few ideas.', created_at: new Date().toISOString(),
    });
    window.dispatchEvent(new Event('focus'));
  });
  await expect(timeline.getByText('I have a few ideas.')).toBeVisible();

  await page.getByRole('button', { name: 'Request overview' }).click();
  await page.getByRole('dialog', { name: 'Request overview' }).getByRole('button', { name: /^Withdraw request/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Withdraw request' }).click();
  await expect(timeline.locator('.conversation-event')).toContainText('Cancelled');
  await expect(timeline.locator('.conversation-request-card')).toContainText('Supplier sourcing');
  await expect(timeline.getByText('Yes, happy to help.')).toBeVisible();
  await expect(timeline.getByText('Thanks, let us plan it.')).toBeVisible();
  await expect(timeline.getByText('I have a few ideas.')).toBeVisible();
});

test('declining a pending request keeps the mentor signed in', async ({ page }) => {
  await page.addInitScript(() => {
    const { user, peer } = window.fixture;
    const createdAt = new Date().toISOString();
    window.fixture.sessions.push({
      id: 3, status: 'pending', title: 'A pending request', created_at: createdAt,
      mentor_id: user.id, mentee_id: peer.id, mentor: user, mentee: peer,
      outbound_message: 'Could you help me with this?',
      request_expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
    });
    window.fixture.messages['/sessions/3/messages'] = [
      { id: 1, sender_id: peer.id, kind: 'request', body: 'Could you help me with this?', created_at: createdAt },
    ];
  });

  await page.goto('/conversations?session=3');
  await page.locator('.conversation-request-card').getByRole('button', { name: 'Decline', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.sessions.find(session => session.id === 3)?.status)).toBe('declined');
  await expect.poll(() => page.evaluate(() => window.fixture.user?.id)).toBe('viewer');
  await expect(page).not.toHaveURL(/\/login/);
  await expect(page.locator('.conversation-request-card')).toContainText('A pending request');
});

test('Explorer page size drives the request, the page count and the boundaries', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { window.fixture.directoryCrowd = 230; });
  await page.locator('.app-sidebar').getByRole('link', { name: 'Explorer' }).click();
  const rows = page.locator('.directory-results .person-row:not(.person-row-skeleton)');
  const pagination = page.locator('.directory-pagination');
  const next = pagination.getByRole('button', { name: 'Next', exact: true });
  const previous = pagination.getByRole('button', { name: 'Previous', exact: true });
  const choose = async size => {
    await page.getByRole('combobox', { name: 'Results per page' }).click();
    await page.locator('.directory-filter-option:visible').filter({ hasText: `${size} per page` }).click();
  };
  const lastRequest = () => page.evaluate(() => window.fixture.calls.filter(call => call.path.startsWith('/directory?')).at(-1).path);

  await expect(rows).toHaveCount(25);
  await expect(pagination).toContainText('Showing 1–25 of 230');
  await expect(pagination).toContainText('1/10');
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(pagination).toContainText('Showing 26–50 of 230');
  await expect(page).toHaveURL(/page=2/);

  // Changing the size goes back to the first page and recounts the pages.
  await choose(100);
  await expect(rows).toHaveCount(100);
  await expect(page).toHaveURL(/size=100/);
  await expect(page).not.toHaveURL(/page=/);
  await expect(pagination).toContainText('Showing 1–100 of 230');
  await expect(pagination).toContainText('1/3');
  await next.click();
  await expect(pagination).toContainText('Showing 101–200 of 230');
  await next.click();
  await expect(rows).toHaveCount(30);
  await expect(pagination).toContainText('Showing 201–230 of 230');
  expect(await lastRequest()).toContain('limit=100&offset=200');
  await expect(next).toBeDisabled();
  await expect(previous).toBeEnabled();
  // The size survives moving between pages.
  await previous.click();
  await expect(page).toHaveURL(/size=100/);
  await expect(pagination).toContainText('Showing 101–200 of 230');

  await choose(50);
  await expect(rows).toHaveCount(50);
  await expect(pagination).toContainText('1/5');
  await expect(next).toBeEnabled();
  await choose(25);
  await expect(rows).toHaveCount(25);
  await expect(page).not.toHaveURL(/size=/);

  // A database that still caps pages at 50 is paged by 50, so nobody is skipped.
  const callsBeforeCap = await page.evaluate(() => { window.fixture.directoryCap = 50; return window.fixture.calls.length; });
  await choose(100);
  await expect(rows).toHaveCount(50);
  await expect(pagination).toContainText('Showing 1–50 of 230');
  await expect(pagination).toContainText('1/5');
  await next.click();
  await expect(pagination).toContainText('Showing 51–100 of 230');
  expect(await lastRequest()).toContain('limit=50&offset=50');
  // Choosing the size the server already serves must not leave the list stuck loading.
  await choose(50);
  await expect(page.locator('.directory-results')).toHaveAttribute('aria-busy', 'false');
  await expect(next).toBeEnabled();
  // Once the cap is known, no later page is first asked for at the wrong offset.
  const cappedRequests = await page.evaluate(from => window.fixture.calls.slice(from).map(call => call.path).filter(path => path.startsWith('/directory?')), callsBeforeCap);
  expect(cappedRequests.filter(path => path.includes('limit=100'))).toHaveLength(1);
  expect(cappedRequests.some(path => path.includes('offset=100'))).toBe(false);

  await page.setViewportSize({ width: 390, height: 844 });
  const phoneFilters = page.getByRole('button', { name: 'More filters' });
  await phoneFilters.click();
  const filterPage = page.getByRole('dialog', { name: 'More filters' });
  await filterPage.locator('summary').getByText('Results per page', { exact: true }).click();
  await expect(filterPage.getByRole('radio', { name: '50 per page' })).toBeChecked();
  await filterPage.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(phoneFilters).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('pending join requests show on Groups in the sidebar', async ({ page }) => {
  await page.goto('/');
  const badge = page.getByTestId('nav-groups-requests-badge');
  await expect(badge).toHaveCount(0);
  await page.evaluate(() => { window.fixture.unread.groupRequests = 2; window.fixture.setUser({ ...window.fixture.user }); });
  await expect(badge).toHaveText('2');
  await expect(badge).toHaveAccessibleName('2 join requests');
});

test('a reopened search is "sent" only when it carries its own request', async ({ page }) => {
  const request = status => ({ id: 9, status, title: 'Another request', outbound_message: 'The wording I actually sent.', mentor_id: 'peer', mentee_id: 'viewer', route_token: 'tok9',
    mentor: { id: 'peer', name: 'Peer Mentor' }, mentee: { id: 'viewer', name: 'Viewer Student' } });
  // The fixture is rebuilt on every load, so state is set first and the search opened in-app.
  const reopen = async (flags, session) => {
    await page.goto('/');
    await page.evaluate(([extra, row]) => {
      Object.assign(window.fixture, extra);
      window.fixture.sessions.push(row);
      history.pushState({}, '', '/?thread=thread');
      dispatchEvent(new PopStateEvent('popstate'));
    }, [flags, session]);
  };
  const draft = page.getByRole('textbox', { name: 'Suggested draft' });

  // Drafted, never sent, while another request with the same person is open: still a draft.
  await reopen({ threadDraft: true }, request('pending'));
  await expect(draft).toHaveValue('Hi Peer, a drafted invite.');
  await expect(draft).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Send request', exact: true })).toBeVisible();
  await expect(page.getByText('Request sent to Peer.')).toHaveCount(0);

  // Sent from this search and since declined: still sent, with its own chat and where it stands.
  await reopen({ threadDraft: true, threadSession: 9 }, request('declined'));
  await expect(page.getByText('Request sent to Peer.')).toBeVisible();
  await expect(page.locator('.discovery-confirmation')).toContainText('Declined');
  await expect(page.getByRole('link', { name: 'Open chat', exact: true })).toHaveAttribute('href', '/c/tok9');
  await expect(draft).toBeDisabled();
  // The message shown is the one sent, not the draft it started from.
  await expect(draft).toHaveValue('The wording I actually sent.');
});
