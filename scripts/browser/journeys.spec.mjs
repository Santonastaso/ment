import { test, expect } from './fixtures.mjs';

async function waitForMotion(page) {
  await page.evaluate(async () => {
    const animations = document.getAnimations().filter(animation =>
      animation.playState === 'running' && animation.effect?.getComputedTiming().iterations !== Infinity
    );
    await Promise.all(animations.map(animation => animation.finished.catch(() => {})));
  });
}

function mockCvPdf() {
  const stream = 'BT /F1 12 Tf 72 720 Td (Invited Tester Engineering Mentor London) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  pdf += offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  return Buffer.from(`${pdf}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
}

test('invited member signs in, changes temporary password, imports CV, and finishes onboarding', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.fixture.persistAuth = true;
    window.fixture.requireFreshAuth = true;
    sessionStorage.setItem('ment.fixture.persistAuth', '1');
    window.fixture.invitedUser = {
      id: 'invited', email: 'invited@example.test', name: 'Invited Tester', role: 'student',
      must_change_password: true, onboarding_complete: false,
    };
    window.fixture.tempPassword = 'temporary-password-2026';
    window.fixture.ingestProposed = {
      department: 'Engineering', job_title: 'Mentor', location: 'Zurigo, Svizzera / Amsterdam, Paesi Bassi (o remoto)',
      can_teach: [{ skill: 'Architecture', example_project: 'Built a platform' }],
      wants_to_learn: ['Leadership'], career_history: [],
    };
    window.fixture.setUser(null);
  });
  await page.getByRole('link', { name: 'Sign in' }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole('textbox', { name: 'Email' }).fill('invited@example.test');
  await page.getByLabel('Password', { exact: true }).fill('temporary-password-2026');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(/\/change-password$/);
  await page.getByLabel('New password').fill('new-private-password-2026');
  await page.getByLabel('Confirm password').fill('new-private-password-2026');
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.locator('#onboarding-import-kind')).toHaveCount(0);
  await expect(page.getByText('Drop a file or click to browse')).toHaveCount(0);
  await expect(page.locator('input[type="file"]')).toBeDisabled();
  await page.getByRole('checkbox').check();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'invited-cv.pdf', mimeType: 'application/pdf', buffer: mockCvPdf(),
  });
  await expect(page.getByRole('heading', { name: 'Your background' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('Invited Tester');
  await expect(page.getByRole('combobox').first()).toContainText('Zurich');
  await expect(page.getByLabel('Department *')).toContainText('Engineering');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'What you can teach' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'What you want to learn' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'When can people reach you?' })).toBeVisible();
  await page.getByTestId('onboarding-accept-terms').check();
  await page.getByRole('button', { name: 'Finish & see my matches' }).click();
  await expect(page).toHaveURL(new URL('/', page.url()).href);
  expect(await page.evaluate(async () => {
    const calls = window.fixture.calls;
    const upload = calls.find(call => call.path === '/profile/ingest');
    const save = calls.find(call => call.path === '/users/me/onboarding');
    return {
      changedPassword: window.fixture.changedPassword,
      reauthenticated: window.fixture.reauthenticated,
      uploaded: [upload.body.get('kind'), upload.body.get('file').name, (await upload.body.get('file').arrayBuffer()).byteLength],
      saved: [save.body.name, save.body.department, save.body.current_role, save.body.can_teach[0].skill, save.body.wants_to_learn[0]],
      acceptedDraft: calls.some(call => call.path === '/profile/ingest/1/accept'),
      ready: window.fixture.user.onboarding_complete,
    };
  })).toEqual({
    changedPassword: 'new-private-password-2026', reauthenticated: true,
    uploaded: ['cv', 'invited-cv.pdf', mockCvPdf().length],
    saved: ['Invited Tester', 'Engineering', 'Mentor', 'Architecture', 'Leadership'],
    acceptedDraft: true, ready: true,
  });
  await page.reload();
  await expect(page).toHaveURL(new URL('/', page.url()).href);
  await expect(page.getByRole('link', { name: 'My profile' })).toBeVisible();
});

test('the public site has one canonical home URL', async ({ page }) => {
  await page.goto('/welcome');
  await page.evaluate(() => { window.fixture.persistAuth = true; window.fixture.setUser(null); });
  await page.goto('/welcome');
  await expect(page).toHaveURL(new URL('/', page.url()).href);
  await expect(page.getByRole('heading', { name: 'The right person is already in your network.' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Sign in' }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('textbox', { name: 'Email' })).toBeVisible();
});

test('onboarding language can be changed before profile setup is complete', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.fixture.setUser({ ...window.fixture.user, onboarding_complete: false }));
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByTestId('lang-it').click();
  await expect(page.getByRole('heading', { name: 'Configura il tuo profilo' })).toBeVisible();
  await page.getByTestId('lang-fr').click();
  await expect(page.getByRole('heading', { name: 'Créez votre profil' })).toBeVisible();
  for (const step of ['Importer', 'Parcours', 'Transmettre', 'Apprendre']) {
    await expect(page.getByText(step, { exact: true })).toBeVisible();
  }
});

test('a saved password with failed reauthentication tells the member to sign in again', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.fixture.invitedUser = {
      id: 'invited', email: 'invited@example.test', name: 'Invited Tester', role: 'student',
      must_change_password: true, onboarding_complete: false,
    };
    window.fixture.tempPassword = 'temporary-password-2026';
    window.fixture.failReauth = true;
    window.fixture.setUser(null);
  });
  await page.getByRole('link', { name: 'Sign in' }).first().click();
  await page.getByRole('textbox', { name: 'Email' }).fill('invited@example.test');
  await page.getByLabel('Password', { exact: true }).fill('temporary-password-2026');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('New password').fill('new-private-password-2026');
  await page.getByLabel('Confirm password').fill('new-private-password-2026');
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByRole('alert')).toContainText('Password saved, but automatic sign-in failed.');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('password reset stays on Ment and accepts a recovery link', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.fixture.setUser(null));
  await page.getByRole('link', { name: 'Sign in' }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole('textbox', { name: 'Email' }).fill('student@example.test');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByText(/reset link/i)).toBeVisible();
  expect(await page.evaluate(() => window.fixture.resetRequest.options.redirectTo)).toBe(new URL('/reset-password', page.url()).href);

  await page.goto('/reset-password#access_token=test&refresh_token=test&type=recovery');
  await expect(page.getByText('Choose a new password', { exact: true })).toBeVisible();
  await page.getByLabel('New password').fill('valid-password-2026');
  await page.getByLabel('Confirm password').fill('valid-password-2026');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('CV import populates onboarding and can be saved', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.fixture.setUser({ ...window.fixture.user, onboarding_complete: false }));
  await expect(page).toHaveURL(/\/onboarding$/);
  const file = page.locator('input[type="file"]');
  await expect(file).toBeDisabled();
  await page.getByRole('checkbox').check();
  await file.setInputFiles({ name: 'resume.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 synthetic CV') });
  await expect(page.getByRole('heading', { name: /Your background/i })).toBeVisible();
  expect(await page.evaluate(() => {
    const paths = window.fixture.calls.map(item => item.path);
    const call = window.fixture.calls.find(item => item.path === '/profile/ingest');
    // The agreement is stored before the file is sent.
    return [call.body.get('kind'), call.body.get('file').name, paths.indexOf('/users/me/consents') < paths.indexOf('/profile/ingest'), window.fixture.consents.map(row => row.purpose)];
  })).toEqual(['cv', 'resume.pdf', true, ['ai_profile_import']]);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'When can people reach you?' })).toBeVisible();
  // The Terms and Privacy notice must be accepted to finish, and that is recorded.
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByText('To finish, accept the Terms of use and confirm you have read the Privacy notice.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Privacy notice' })).toHaveAttribute('href', '/privacy');
  await page.getByTestId('onboarding-accept-terms').check();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page).toHaveURL(new URL('/', page.url()).href);
  expect(await page.evaluate(() => window.fixture.calls.some(item => item.path === '/profile/ingest/1/accept'))).toBe(true);
  expect(await page.evaluate(() => window.fixture.consents.map(row => row.purpose))).toEqual(['ai_profile_import', 'terms_privacy']);
});

test('Messages keeps the list and chat layout steady while switching conversations', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.fixture.messages['/sessions/1/messages'] = [{ id: 81, body: 'First thread only', sender_id: 'peer', created_at: new Date().toISOString() }];
    window.fixture.sessions[0].route_token = 'first-chat';
    window.fixture.sessions[1].route_token = 'second-chat';
  });
  await page.getByRole('link', { name: 'Messages' }).click();
  await expect(page).toHaveURL(/\/c\/first-chat$/);
  await expect(page.locator('.conversation-header strong')).toHaveText('Peer 1');
  await expect(page.locator('.page-transition')).toHaveCSS('animation-name', 'none');
  await page.locator('.page-transition').evaluate(element => { element.dataset.testIdentity = 'retained'; });
  await expect(page.locator('.conversation-messages')).toContainText('First thread only');
  await page.evaluate(() => { window.fixture.holdLoads = ['/sessions/2/messages']; });
  await page.locator('.conversation-list-item').filter({ hasText: 'Peer 2' }).click();
  await expect(page).toHaveURL(/\/c\/second-chat$/);
  await expect(page.locator('.conversation-messages')).not.toContainText('First thread only');
  await expect(page.locator('.conversation-header strong')).toHaveText('Peer 2');
  await expect(page.locator('.conversation-filters')).toBeVisible();
  await expect(page.locator('.conversation-list-item')).toHaveCount(3);
  await expect(page.locator('.conversation-messages [role="status"]')).toHaveCount(0);
  await expect(page.locator('.conversation-list-skeleton')).toHaveCount(0);
  await expect(page.locator('.conversation-thread-skeleton')).toHaveCount(0);
  await expect(page.locator('.conversation-composer')).toBeVisible();
  await expect(page.locator('.page-transition')).toHaveAttribute('data-test-identity', 'retained');
  expect(await page.locator('.conversation-thread').evaluate(element => getComputedStyle(element).animationName)).toBe('none');
  await page.evaluate(() => window.fixture.pendingLoads.splice(0).forEach(resolve => resolve()));
  await page.evaluate(() => { window.fixture.holdLoads = ['/sessions/1/messages']; });
  await page.locator('.conversation-list-item').filter({ hasText: 'Peer 1' }).click();
  await expect(page.locator('.conversation-header strong')).toHaveText('Peer 1');
  await expect(page.locator('.conversation-messages [role="status"]')).toHaveCount(0);
  await page.evaluate(() => window.fixture.pendingLoads.splice(0).forEach(resolve => resolve()));
});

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
  await page.getByRole('button', { name: 'Meeting actions' }).click();
  await page.getByRole('menuitem', { name: 'Reflect now' }).click();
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

test('Home greeting stays static', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  const greeting = page.locator('.discovery-greeting-scene');
  const original = await greeting.textContent();
  await page.clock.fastForward(15000);
  await expect(greeting).toHaveText(original);
  await expect(greeting.locator('span')).toHaveCount(0);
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

test('onboarding shows the current step on mobile and the destination for alumni', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.evaluate(() => window.fixture.setUser({ ...window.fixture.user, role: 'alumnus', onboarding_complete: false }));
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByText('Step 1 of 5 · Import')).toBeVisible();
  await page.getByRole('button', { name: /^Skip/ }).click();
  await expect(page.getByText('Step 2 of 5 · Background')).toBeVisible();
  await page.getByRole('textbox', { name: 'Full name' }).fill('Test Alumnus');
  await page.getByRole('textbox', { name: 'Role title *' }).fill('Alumnus');
  await page.getByLabel('Department *').click();
  await page.getByRole('option', { name: 'Finance', exact: true }).click();
  for (let step = 0; step < 3; step++) await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByText('Step 5 of 5 · Availability')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Finish & open messages' })).toBeVisible();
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
  await expect(step).toContainText('Did you meet?');
  await page.locator('.conversation-request-card').getByRole('button', { name: 'Reflect now' }).click();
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
  await page.locator('.conversation-request-card').getByRole('button', { name: 'Reflect now' }).click();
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
  await page.getByRole('button', { name: 'Meeting actions' }).click();
  await page.getByRole('menuitem', { name: /We didn't meet/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mark as not held' }).click();
  await expect(step).toHaveCount(0);
  await expect(page.locator('.conversation-header-person')).toContainText('Cancelled');
  expect(await page.evaluate(() => window.fixture.sessions.find(item => item.id === 1).status)).toBe('cancelled');
});

test('Home lets a member start a search without choosing their own role', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('What best describes you?')).toHaveCount(0);
  const composer = page.getByRole('textbox', { name: 'Describe who could help' });
  await composer.fill('finance');
  await composer.press('Enter');
  await expect(page.getByText('Which finance skill would you like help with?')).toBeVisible();
  expect(await page.evaluate(() => window.fixture.calls.find((call) => call.path === '/discovery/matches')?.body)).toMatchObject({ query: 'finance' });
});

test('Home leads with search and opens examples only on demand @responsive', async ({ page }) => {
  await page.addInitScript(() => {
    window.fixture.savedSearches = [{ id: 'thread', title: 'Financial modelling', archived: true }];
  });
  await page.goto('/');
  const title = page.getByRole('heading', { name: 'Find the right person', level: 1 });
  const composer = page.getByRole('textbox', { name: 'Describe who could help' });
  const send = page.getByRole('button', { name: 'Send message', exact: true });
  const examples = page.locator('.discovery-example-picker');
  const summary = examples.getByRole('button', { name: 'Try an example' });
  const example = page.getByRole('button', { name: 'Someone to help me prepare for consulting interviews' });
  await expect(title).toBeVisible();
  await expect(composer).toBeInViewport();
  await expect(send).toBeDisabled();
  await expect(example).toBeHidden();
  expect((await send.boundingBox()).width).toBeGreaterThanOrEqual(44);
  expect((await summary.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  await expect(page.getByTestId('discovery-ai-note')).toBeVisible();
  const phone = page.viewportSize().width <= 700;
  const history = phone ? page.getByRole('button', { name: 'History', exact: true })
    : page.locator('.discovery-history summary');
  await history.click();
  await expect(page.getByRole('button', { name: 'Resume search: Financial modelling' })).toBeVisible();
  if (phone) {
    await page.keyboard.press('Escape');
    await expect(history).toBeFocused();
  } else {
    await history.click();
  }
  await composer.fill('  ');
  await expect(send).toBeDisabled();
  await composer.fill('finance');
  await expect(send).toBeEnabled();
  await summary.click();
  await expect(example).toBeVisible();
  if (phone) await page.screenshot({ path: test.info().outputPath('home-examples-phone.png'), animations: 'disabled' });
  await expect(composer).toHaveValue('finance');
  await summary.click();
  await expect(example).toBeHidden();
  await summary.click();
  await example.click();
  await expect.poll(() => page.evaluate(() => window.fixture.calls.find(call => call.path === '/discovery/matches')?.body?.query))
    .toBe('Someone to help me prepare for consulting interviews');
});

test('Home navigation resets an active discovery conversation', async ({ page }) => {
  await page.goto('/');
  const composer = page.getByRole('textbox', { name: 'Describe who could help' });
  await composer.fill('finance');
  await composer.press('Enter');
  await expect(page.getByText('Which finance skill would you like help with?')).toBeVisible();
  await page.locator('.app-sidebar').getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('textbox', { name: 'Describe who could help' })).toHaveValue('');
  await expect(page.getByText('Which finance skill would you like help with?')).toHaveCount(0);
  await expect(page).toHaveURL(new URL('/', page.url()).href);
});

test('profile overview shows saved skills before the first session and CV can update them', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.fixture.profile = {
      ...window.fixture.user, department: 'Engineering', current_role: 'Engineer', career: [{ role: 'Engineer', department: 'Engineering' }],
      skills: [{ id: 5, skill: 'Architecture', type: 'can_teach', example_project: 'Built a platform' }],
      skillProgress: [],
    };
  });
  await page.locator('.app-sidebar').getByRole('link', { name: 'My profile' }).click();
  await expect(page.locator('.skill-cloud-word').getByText('Architecture', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit profile' }).click();
  await page.getByRole('button', { name: 'Update from CV' }).click();
  await expect(page.getByText('Choose CV file', { exact: true })).toBeVisible();
  await expect(page.locator('input[type="file"]')).toHaveClass(/sr-only/);
  await page.getByRole('dialog').getByRole('checkbox').check();
  await page.locator('input[type="file"]').setInputFiles({ name: 'updated.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 synthetic CV') });
  await expect(page.getByRole('button', { name: 'Apply CV suggestions' })).toBeVisible();
  await page.getByRole('button', { name: 'Apply CV suggestions' }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.calls.some(call => call.path === '/users/me/onboarding'))).toBe(true);
  const saved = await page.evaluate(() => window.fixture.calls.find(call => call.path === '/users/me/onboarding').body);
  expect(saved.can_teach[0].skill).toBe('Architecture');
  expect(saved.career[0].role).toBe('Engineer');
});

test('profile biography is readable without a popup and its identity uses the app type scale', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { window.fixture.profile = { ...window.fixture.user, bio: 'I help students connect their ideas to real work.', department: 'Engineering', linkedin_url: 'www.linkedin.com/in/viewer' }; });
  await page.locator('.app-sidebar').getByRole('link', { name: 'My profile' }).click();
  const about = page.getByRole('region', { name: 'About' });
  await expect(about).toContainText('I help students connect their ideas to real work.');
  await expect(page.getByRole('tabpanel').getByRole('link', { name: 'linkedin.com/in/viewer' })).toHaveAttribute('href', 'https://www.linkedin.com/in/viewer');
  await expect(page.locator('.profile-identity-meta').getByRole('link', { name: 'LinkedIn' })).toHaveCount(0);
  await expect(page.locator('.profile-identity-row').getByRole('button', { name: 'Viewer Student' })).toHaveCount(0);
  const factSize = await page.locator('.profile-identity-facts > span').first().evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  expect(factSize).toBeGreaterThanOrEqual(13);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(about).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('the chat peer avatar opens their profile directly', async ({ page }) => {
  await page.goto('/conversations?session=1');
  const avatar = page.locator('.conversation-header').getByRole('link', { name: 'View profile: Peer 1' });
  await expect(avatar).toHaveAttribute('href', '/profile/peer-1');
  await avatar.click();
  await expect(page).toHaveURL(/\/profile\/peer-1$/);
});

test('a discovered member can open a full profile before any conversation exists', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.fixture.sessions = [];
    window.fixture.peer.bio = 'I can help with financial modelling.';
  });
  await page.locator('nav').getByRole('link', { name: 'Explorer' }).click();
  await page.locator('.directory-results .person-row-name').first().click();
  await expect(page).toHaveURL(/\/profile\/peer$/);
  await expect(page.getByRole('region', { name: 'About' })).toContainText('I can help with financial modelling.');
  await expect(page.getByTestId('request-session')).toBeVisible();
});

test('public profile phone layout does not collapse the name beside its action @responsive', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('.discovery-greeting-scene')).toBeVisible();
  await page.evaluate(() => {
    Object.assign(window.fixture.peer, { name: 'Alexandria Testperson', session_id: 1 });
  });
  const menu = page.getByRole('button', { name: 'Open navigation' });
  if (page.viewportSize().width <= 700) await menu.click();
  await page.locator('nav').getByRole('link', { name: 'Explorer' }).click();
  await page.locator('.directory-results .person-row-name').first().click();
  const name = page.locator('.profile-identity-name');
  await expect(name).toHaveText('Alexandria Testperson');
  await expect(page.getByRole('link', { name: 'Open chat', exact: true })).toBeVisible();
  await page.setViewportSize({width:320,height:680});
  expect((await name.boundingBox()).width).toBeGreaterThan(150);
  const identity = page.locator('.profile-identity-main');
  const actions = page.locator('.profile-identity-row > .shrink-0');
  expect((await actions.boundingBox()).y).toBeGreaterThan((await identity.boundingBox()).y);
});

test('career actions sit below descriptive text and Home greeting clears the header @responsive', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('.discovery-greeting-scene')).toBeVisible();
  await page.evaluate(() => {
    window.fixture.profile = {...window.fixture.user, career:[{id:1, role:'Senior Frontend Engineer', description:'Owns the core interface and shared components.', department:'Engineering', company:'Test company'}]};
  });
  const menu = page.getByRole('button', { name: 'Open navigation' });
  if (page.viewportSize().width <= 700) await menu.click();
  await page.locator('nav').getByRole('link', {name:'My profile'}).click();
  await page.getByRole('tab', {name:'Experience'}).click();
  await page.setViewportSize({width:320,height:680});
  const role = page.getByText('Senior Frontend Engineer',{exact:true});
  await expect(role).toBeVisible();
  expect((await role.boundingBox()).width).toBeGreaterThan(210);
  expect((await page.getByRole('button',{name:'Edit',exact:true}).boundingBox()).y).toBeGreaterThan((await role.boundingBox()).y);
  await page.goto('/');
  const header = page.locator('.discovery-page-title');
  const greeting = page.locator('.discovery-greeting-scene');
  const [a,b] = await Promise.all([header.boundingBox(),greeting.boundingBox()]);
  expect(b.y).toBeGreaterThanOrEqual(a.y+a.height-1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('conversation header keeps names readable and actions reachable @responsive', async ({ page }) => {
  const isPhone = page.viewportSize().width <= 700;
  const isCompact = page.viewportSize().width <= 1000;
  await page.goto('/conversations?session=1');
  const header = page.locator('.conversation-header');
  const back = header.locator('.conversation-back');
  const remove = header.getByRole('button', { name: 'Delete conversation' });
  const title = header.locator('.conversation-header-person');
  await expect(title).toContainText('Peer 1');
  expect((await title.boundingBox()).width).toBeGreaterThanOrEqual(isPhone ? 140 : 200);
  const info = header.getByRole('button', { name: 'Request overview' });
  const infoRect = await info.boundingBox();
  expect(infoRect.width).toBeGreaterThanOrEqual(isPhone ? 44 : 40);
  if (isCompact) {
    await expect(back).toBeVisible();
    await expect(remove).toHaveCount(0);
  } else {
    await expect(back).toBeHidden();
    await expect(remove).toHaveCount(0);
  }
  if (isPhone) await expect(page.getByRole('button', { name: 'Open navigation' })).toBeHidden();
  await info.click();
  const dialog = page.getByRole('dialog', { name: 'Request overview' });
  await expect(dialog.getByRole('button', { name: 'Delete conversation' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  if (isCompact) {
    await back.click();
    if (isPhone) await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();
    else await expect(page.locator('.conversation-list')).toBeVisible();
  }
});

test('phone workspace aligns navigation on every main screen and protects content behind it @responsive', async ({ page }) => {
  const phone = page.viewportSize().width <= 700;
  const screens = [
    ['/', '.discovery-page-title', '.discovery-page-title > span'],
    ['/explorer', '.page-title-row', '.page-title-row h1'],
    ['/groups', '.page-title-row', '.page-title-row h2'],
    ['/conversations?filter=all', '.conversation-list > header', '.conversation-list-heading h1'],
    ['/profile', '.page-title-row', '.page-title-row h1'],
  ];
  for (const [route, header, heading] of screens) {
    await page.goto(route);
    const title = page.locator(heading);
    await expect(title).toBeVisible();
    const menu = page.locator(header).getByRole('button', { name: 'Open navigation' });
    if (!phone) {
      await expect(menu).toBeHidden();
      await expect(page.locator('#app-sidebar').getByRole('navigation')).toBeVisible();
      continue;
    }
    const [m, t] = await Promise.all([menu.boundingBox(), title.boundingBox()]);
    expect(m.width).toBeGreaterThanOrEqual(44);
    expect(m.x + m.width).toBeLessThanOrEqual(t.x);
    expect(Math.abs(m.y + m.height / 2 - t.y - t.height / 2)).toBeLessThan(2);
    expect(await page.locator('main').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  if (phone) {
    const menu = page.getByRole('button', { name: 'Open navigation' });
    await menu.click();
    await expect(page.locator('#app-sidebar').getByRole('navigation')).toBeVisible();
    expect(await page.locator('main').evaluate(el => Boolean(el.closest('[inert]')))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
  }
});

async function checkPhoneDetail(page, dialog) {
  await expect(dialog).toBeVisible();
  const dimensions = await dialog.boundingBox();
  expect(dimensions.x).toBe(0);
  expect(dimensions.y).toBe(0);
  expect(dimensions.width).toBe(page.viewportSize().width);
  expect(dimensions.height).toBe(page.viewportSize().height);
  const back = dialog.getByRole('button', { name: 'Back', exact: true });
  const bounds = await back.boundingBox();
  expect(bounds.x).toBeLessThan(24);
  expect(bounds.y).toBeLessThan(18);
  expect(bounds.height).toBeGreaterThanOrEqual(44);
  expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  return back;
}

test('Explorer filters open at full phone width and preserve the selection on Back @responsive', async ({ page }) => {
  const phone = page.viewportSize().width <= 700;
  await page.goto('/explorer');
  await expect(page.locator('.directory-results .person-row-name').first()).toBeVisible();
  if (!phone) {
    await page.getByRole('button', { name: 'More filters' }).click();
    const who = page.getByRole('combobox', { name: 'Who' });
    await who.click();
    await expect(page.getByRole('listbox').getByRole('option', { name: 'Alumni', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(who).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    return;
  }
  const trigger = page.getByRole('button', { name: 'More filters' });
  await trigger.click();
  const explorerFilters = page.getByRole('dialog', { name: 'More filters' });
  const explorerBack = await checkPhoneDetail(page, explorerFilters);
  const who = explorerFilters.locator('summary').filter({ hasText: /^Who/ });
  await expect.poll(async () => (await who.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await who.click();
  await explorerFilters.getByRole('radio', { name: 'Alumni', exact: true }).check();
  await expect(who).toContainText('Alumni');
  await expect(explorerFilters.locator('label').filter({ hasText: /^Alumni$/ }).locator('.phone-directory-indicator')).toBeVisible();
  await expect(page).not.toHaveURL(/persona=alumnus/);
  await explorerFilters.locator('summary').getByText('Languages', { exact: true }).click();
  await explorerFilters.getByRole('checkbox', { name: 'French' }).check();
  await explorerFilters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/persona=alumnus.*language=fr/);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await explorerFilters.locator('summary').getByText('Who', { exact: true }).click();
  await expect(explorerFilters.getByRole('radio', { name: 'Alumni', exact: true })).toBeChecked();
  await explorerFilters.getByRole('radio', { name: 'Students', exact: true }).check();
  await explorerBack.click();
  await expect(page).toHaveURL(/persona=alumnus.*language=fr/);
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Messages filters return to a navigable inbox after selection @responsive', async ({ page }) => {
  const phone = page.viewportSize().width <= 700;
  await page.goto('/conversations?filter=all');
  await page.getByRole('button', { name: 'More filters' }).click();
  const chatFilters = phone ? page.getByRole('dialog', { name: 'Filter conversations' }) : page.getByRole('group', { name: 'Filter conversations' });
  if (phone) await checkPhoneDetail(page, chatFilters);
  await chatFilters.getByRole('button', { name: /^Past/ }).click();
  await expect(page).toHaveURL(/filter=past/);
  if (phone) {
    await expect(chatFilters).toBeHidden();
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.locator('#app-sidebar').getByRole('link', { name: /^Groups/ }).click();
    await expect(page.getByRole('heading', { name: 'Groups', level: 2 })).toBeVisible();
  }
});

test('Group management keeps long names and both admin actions reachable @responsive', async ({ page }) => {
  const phone = page.viewportSize().width <= 700;
  await page.goto('/groups');
  await expect(page.getByRole('heading', { name: 'Groups', level: 2 })).toBeVisible();
  await page.evaluate(() => {
    window.fixture.groupProfiles['another-peer'].name = 'Alexandria Longname Montgomery';
    window.fixture.groupMembers[1].find(member => member.user_id === 'another-peer').role = 'admin';
  });
  await page.getByRole('button', { name: 'Group info' }).click();
  await page.getByRole('button', { name: 'Manage members', exact: true }).click();
  const manager = page.getByRole('dialog', { name: /Manage members/ });
  const groupBack = phone ? await checkPhoneDetail(page, manager) : manager.getByRole('button', { name: 'Close', exact: true });
  await expect(manager.getByRole('textbox', { name: 'Find a person' })).toBeVisible();
  const admin = manager.locator('.group-roster-row').filter({ hasText: 'Alexandria Longname Montgomery' });
  await expect(admin.getByRole('button', { name: 'Remove admin' })).toBeVisible();
  await expect(admin.getByRole('button', { name: 'Remove', exact: true })).toBeVisible();
  expect(await admin.evaluate(row => row.scrollWidth - row.clientWidth)).toBeLessThanOrEqual(1);
  await groupBack.click();
  await expect(manager).toBeHidden();
});

test('scheduled meeting state and actions stay above the transcript @responsive', async ({ page }) => {
  await page.goto('/groups');
  await expect(page.getByRole('heading', { name: 'Groups', exact: true, level: 2 })).toBeVisible();
  await page.evaluate(() => {
    Object.assign(window.fixture.sessions[0], { status: 'scheduled', scheduled_at: new Date(Date.now() + 86400000).toISOString() });
    sessionStorage.setItem('ment.fixture.sessions', JSON.stringify(window.fixture.sessions));
  });
  await page.goto('/conversations?session=1');
  const state = page.getByTestId('meeting-next-step');
  await expect(state).toContainText('Meeting ·');
  const card = await page.locator('.conversation-lifecycle-dock').boundingBox();
  const messages = await page.locator('.conversation-messages').boundingBox();
  expect(card.y + card.height).toBeLessThanOrEqual(messages.y + 1);
  await page.getByRole('button', { name: 'Meeting actions' }).click();
  await page.getByRole('menuitem', { name: 'Change time' }).click();
  await expect(state.getByLabel('Set meeting time')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 780 });
  const mobileCard = await page.locator('.conversation-lifecycle-dock').boundingBox();
  const mobileMessages = await page.locator('.conversation-messages').boundingBox();
  expect(mobileCard.y + mobileCard.height).toBeLessThanOrEqual(mobileMessages.y + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('phone composer stays in the shortened visual viewport and keeps drafts @responsive', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/groups');
  await expect(page.getByRole('heading', { name: 'Groups', exact: true, level: 2 })).toBeVisible();
  await page.evaluate(() => {
    const requestTime = Date.now() - 3600000;
    window.fixture.sessions[0].created_at = new Date(requestTime).toISOString();
    sessionStorage.setItem('ment.fixture.sessions', JSON.stringify(window.fixture.sessions));
    window.fixture.messages['/sessions/1/messages'] = Array.from({ length: 20 }, (_, index) => ({
      id: 100 + index, session_id: 1, sender_id: 'peer-1', kind: 'message',
      body: `Preview line ${index + 1}`, created_at: new Date(requestTime + (index + 1) * 60000).toISOString(),
    }));
    sessionStorage.setItem('ment.fixture.messages', JSON.stringify(window.fixture.messages));
  });
  await page.goto('/conversations?session=1');
  const lastMessage = page.locator('.conversation-messages').getByText('Preview line 20', { exact: true });
  await expect(lastMessage).toBeInViewport({ ratio: 1 });
  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  await composer.fill('A draft that stays put');
  await page.evaluate(() => {
    const vv = window.visualViewport;
    Object.defineProperties(vv, {
      height: { configurable: true, get: () => 470 },
      offsetTop: { configurable: true, get: () => 0 },
    });
    vv.dispatchEvent(new Event('resize'));
  });
  const shell = page.locator('.conversations-shell');
  await expect(shell).toHaveAttribute('data-keyboard', 'open');
  const field = await composer.boundingBox();
  expect(field.y + field.height).toBeLessThanOrEqual(470);
  await expect(lastMessage).toBeInViewport({ ratio: 1 });
  await expect(composer).toHaveValue('A draft that stays put');
  await composer.blur();
  await expect(shell).not.toHaveAttribute('data-keyboard', 'open');
  await expect(composer).toHaveValue('A draft that stays put');
});

test('notification address changes only after confirmation', async ({ page }) => {
  await page.goto('/profile?tab=availability');
  const field = page.getByRole('textbox', { name: 'Email for notifications' });
  await field.fill('new-address@example.org');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Check that inbox');
  expect(await page.evaluate(() => window.fixture.user.notification_email || null)).toBe(null);

  await page.goto(`/profile?tab=availability#verify-notification-email=${'a'.repeat(64)}`);
  await expect(field).toHaveValue('new-address@example.org');
  await expect.poll(() => page.evaluate(() => window.fixture.user.notification_email)).toBe('new-address@example.org');
  await expect(page).toHaveURL(/\/profile\?tab=availability$/);

  await field.fill('');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  expect(await page.evaluate(() => window.fixture.user.notification_email)).toBe(null);
});

test('Experience descriptions grow with their content without a resize handle or inner scrollbar', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.fixture.profile = {
      ...window.fixture.user,
      skills: [],
      career: [{ id: 7, role: 'Analyst', department: 'Finance', company: 'Ment', description: 'A short description.' }],
    };
  });
  await page.locator('.app-sidebar').getByRole('link', { name: 'My profile' }).click();
  await page.getByRole('tab', { name: 'Experience' }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  const description = page.locator('.career-entry-form textarea');
  await description.fill(Array.from({ length: 8 }, (_, index) => `Line ${index + 1}: a detailed account of the work and its impact.`).join('\n'));
  const box = await description.evaluate(element => ({
    height: element.getBoundingClientRect().height,
    scrollHeight: element.scrollHeight,
    overflowY: getComputedStyle(element).overflowY,
    resize: getComputedStyle(element).resize,
  }));
  expect(box.height).toBeGreaterThanOrEqual(box.scrollHeight);
  expect(box.overflowY).toBe('hidden');
  expect(box.resize).toBe('none');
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

test('Groups heading aligns with the sidebar toggle without an empty card', async ({ page }) => {
  await page.goto('/groups');
  const heading = page.getByRole('heading', { name: 'Groups', level: 2 });
  const toggle = page.locator('.app-sidebar').getByRole('button', { name: 'Close sidebar' }).last();
  const [headingBox, toggleBox] = await Promise.all([heading.boundingBox(), toggle.boundingBox()]);
  expect(Math.abs(headingBox.y + headingBox.height / 2 - toggleBox.y - toggleBox.height / 2)).toBeLessThan(4);
  await expect(page.locator('.group-list-card')).toHaveCount(0);
});

test('Groups and Explorer share a frame while Profile uses an open workspace', async ({ page }) => {
  const headers = { '/groups': '.page-title-row', '/explorer': '.page-title-row', '/profile': '.page-title-row' };
  const frames = {};
  for (const [route, header] of Object.entries(headers)) {
    await page.goto(route);
    const frame = page.locator('.page-frame');
    await expect(frame).toHaveCount(1);
    await expect(frame).toBeVisible();
    frames[route] = await frame.evaluate((element, headerSelector) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      const headerRect = document.querySelector(headerSelector).getBoundingClientRect();
      return {
        left: rect.left, right: rect.right, top: rect.top,
        headerTop: headerRect.top, headerHeight: headerRect.height,
        border: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
        radius: style.borderTopLeftRadius, background: style.backgroundColor,
        // A frame holds dividers and spacing, never another filled panel.
        panels: [...element.querySelectorAll('[data-slot="card"], section')].filter(panel => getComputedStyle(panel).backgroundColor !== 'rgba(0, 0, 0, 0)').length,
      };
    }, header);
  }
  const groups = frames['/groups'];
  for (const frame of [frames['/groups'], frames['/explorer']]) {
    expect(frame.left).toBeCloseTo(groups.left, 0);
    expect(frame.right).toBeCloseTo(groups.right, 0);
    expect(frame.headerTop).toBeCloseTo(groups.headerTop, 0);
    expect(frame.headerHeight).toBeCloseTo(68, 0);
    expect(frame.border).toBe('1px solid rgb(226, 224, 241)');
    expect(frame.radius).toBe('16px');
    expect(frame.background).toBe(groups.background);
    expect(frame.panels).toBe(0);
  }
  const profileFrame = frames['/profile'];
  expect(profileFrame.left).toBeCloseTo(groups.left, 0);
  expect(profileFrame.right).toBeCloseTo(groups.right, 0);
  expect(profileFrame.border).toMatch(/^0px none /);
  // Groups adds breathing room beneath the tabs without moving the shared page header.
  expect(groups.top - frames['/profile'].top).toBeCloseTo(16, 0);
});

test('every page title sits on the same line', async ({ page }) => {
  const titles = {
    '/': '.discovery-page-title span',
    '/conversations': '.conversation-list-heading h1',
    '/groups': '.page-title-row h2',
    '/explorer': '.page-title-row h1',
    '/profile': '.page-title-row h1',
  };
  const measured = {};
  for (const [route, selector] of Object.entries(titles)) {
    await page.goto(route);
    const title = page.locator(selector);
    await expect(title).toBeVisible();
    await waitForMotion(page);
    measured[route] = await title.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return { left: rect.left, center: rect.top + rect.height / 2, size: style.fontSize, weight: style.fontWeight };
    });
  }
  const reference = measured['/groups'];
  for (const title of Object.values(measured)) {
    expect(Math.abs(title.left - reference.left)).toBeLessThan(1);
    expect(Math.abs(title.center - reference.center)).toBeLessThan(2);
    expect(title.size).toBe('24px');
    expect(title.weight).toBe(reference.weight);
  }
});

test('Groups aligns Create with the tabs and separates the list @responsive', async ({ page }) => {
  await page.goto('/groups');
  const phone = page.viewportSize().width <= 700;
  const tabs = page.getByRole('tablist');
  const tab = tabs.getByRole('tab', { name: 'My groups', exact: true });
  const create = page.getByRole('button', { name: 'Create a group', exact: true });
  await expect(page.getByRole('tabpanel').getByText('Test Group', { exact: true })).toBeVisible();
  await expect(tabs.getByRole('button', { name: 'Create a group' })).toHaveCount(0);
  const [tabBox, createBox, toolbarBox, panelBox] = await Promise.all([
    tab.boundingBox(), create.boundingBox(), page.locator('.groups-tab-toolbar').boundingBox(),
    page.getByRole('tabpanel').locator('.page-frame').boundingBox(),
  ]);
  expect(Math.abs(tabBox.y + tabBox.height / 2 - createBox.y - createBox.height / 2)).toBeLessThan(2);
  expect(panelBox.y - toolbarBox.y - toolbarBox.height).toBeGreaterThanOrEqual(15);
  expect(createBox.height).toBeGreaterThanOrEqual(phone ? 44 : 40);
  if (phone) {
    await expect(create.getByText('Create a group', { exact: true })).toBeHidden();
    expect(createBox.width).toBeCloseTo(createBox.height, 0);
  } else {
    await expect(create.getByText('Create a group', { exact: true })).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  await create.click();
  const dialog = page.getByRole('dialog', { name: 'Create a group' });
  await expect(dialog.getByRole('textbox', { name: 'Group name' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('Groups splits into My groups and Explore tabs', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.fixture.groups.push({ id: 7, name: 'Open Club', description: 'Anyone can ask to join', joined: false, is_owner: false, member_count: 4 });
  });
  await page.locator('.app-sidebar').getByRole('link', { name: 'Groups' }).click();
  const rows = page.locator('main article.person-row');
  await expect(page.getByRole('tab', { name: 'My groups', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Test Group');
  await page.getByRole('tab', { name: 'Explore', exact: true }).click();
  await expect(page).toHaveURL(/tab=explore/);
  await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'groups-tab-explore');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Open Club');
  await rows.getByRole('button', { name: 'Group info' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Request to join' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.page-frame')).toHaveCount(1);
  await page.getByRole('tab', { name: 'Explore', exact: true }).press('ArrowLeft');
  await expect(page.getByRole('tab', { name: 'My groups', exact: true })).toBeFocused();
  await expect(rows).toContainText('Test Group');
});

test('the top of a page stays put while its content scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 320 });
  const pinned = { '/explorer': ['.page-title-row', '.directory-search-panel form', '.directory-filter', '.directory-pagination'], '/profile': ['.page-title-row', '.page-tabs'] };
  for (const [route, selectors] of Object.entries(pinned)) {
    await page.goto(route);
    await expect(page.locator('.page-frame')).toBeVisible();
    const tops = () => page.evaluate(list => list.map(selector => document.querySelector(selector).getBoundingClientRect().top), selectors);
    const frameTop = () => page.locator('.page-frame').evaluate(element => element.getBoundingClientRect().top);
    const [before, frameBefore] = [await tops(), await frameTop()];
    await page.locator('main').evaluate(main => { main.scrollTop = 60; });
    expect(await page.locator('main').evaluate(main => main.scrollTop)).toBeGreaterThan(0);
    expect(await tops()).toEqual(before);
    expect(await frameTop()).toBeLessThan(frameBefore);
  }
});

test('buttons and fields on a page share one height', async ({ page }) => {
  for (const route of ['/explorer', '/groups', '/profile', '/profile?tab=availability', '/profile?tab=experience']) {
    await page.goto(route);
    await expect(page.locator('.page-frame')).toBeVisible();
    const heights = await page.locator('main').evaluate(main => [...main.querySelectorAll('[data-slot="button"], input.input')]
      .filter(element => element.getBoundingClientRect().height > 0 && !element.closest('.page-tabs'))
      .map(element => Math.round(element.getBoundingClientRect().height)));
    expect(heights.length).toBeGreaterThan(0);
    expect([...new Set(heights)], route).toEqual([40]);
  }
  // The identity opens the profile; the row keeps only one prominent action.
  await page.goto('/explorer');
  const profile = page.locator('.directory-results .directory-profile-link').first();
  const action = page.locator('.directory-results .person-row-actions > :first-child').first();
  await expect(profile).toHaveAttribute('href', /\/profile\//);
  await expect(page.locator('.directory-results .person-row').first().locator('.person-row-actions > *')).toHaveCount(1);
  const fill = locator => locator.evaluate(element => getComputedStyle(element).backgroundColor);
  expect(await fill(action)).toBe('rgb(30, 27, 58)');
  expect(await fill(profile)).toBe('rgba(0, 0, 0, 0)');
});

test('Profile tabs are underline tabs in the header row', async ({ page }) => {
  await page.goto('/profile');
  const selected = page.getByRole('tab', { name: 'Overview', exact: true });
  const other = page.getByRole('tab', { name: 'Skills', exact: true });
  const look = tab => tab.evaluate(element => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, radius: style.borderRadius, underline: style.boxShadow };
  });
  const [on, off] = [await look(selected), await look(other)];
  expect(on.background).toBe('rgba(0, 0, 0, 0)');
  expect(on.radius).toBe('0px');
  expect(on.underline).toContain('0px -2px 0px 0px inset');
  expect(on.underline).not.toBe(off.underline);
  expect(off.underline).toContain('rgba(0, 0, 0, 0)');
});

test('quiet controls keep a visible edge and avatars share one style', async ({ page }) => {
  const edge = locator => locator.evaluate(element => {
    const style = getComputedStyle(element);
    return `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`;
  });
  const fill = locator => locator.evaluate(element => getComputedStyle(element).backgroundColor);
  await page.goto('/explorer');
  await expect(page.locator('.directory-pagination')).toBeVisible();
  for (const control of [
    page.locator('.directory-filter').first(),
    page.locator('.directory-search-panel input').first(),
  ]) expect(await edge(control)).toBe('1px solid rgb(139, 134, 168)');
  expect(await edge(page.getByRole('button', { name: 'Search', exact: true }))).toContain('rgba(0, 0, 0, 0)');
  // Initials sit on one of four brand tints, always in Ink, and the same
  // person keeps the same tint wherever they appear.
  const tints = ['rgb(231, 229, 245)', 'rgb(255, 227, 222)', 'rgb(217, 244, 236)', 'rgb(227, 226, 234)'];
  const ink = locator => locator.evaluate(element => getComputedStyle(element).color);
  const avatar = page.locator('.person-row [data-slot="avatar-fallback"]').first();
  expect(tints).toContain(await fill(avatar));
  expect(await ink(avatar)).toBe('rgb(30, 27, 58)');
  const own = page.locator('.app-sidebar [data-slot="avatar-fallback"]').first();
  const ownTint = await fill(own);
  expect(tints).toContain(ownTint);
  expect(await ink(own)).toBe('rgb(30, 27, 58)');
  await page.goto('/groups');
  expect(await fill(page.locator('.group-row-mark').first())).toBe('rgb(231, 229, 245)');
  await page.goto('/profile');
  expect(await fill(page.getByRole('tabpanel').locator('[data-slot="avatar-fallback"]').first())).toBe(ownTint);
});

test('dates use one format with the year only outside the current one', async ({ page }) => {
  await page.goto('/groups');
  const labels = await page.evaluate(async () => {
    const { formatDay, formatDayTime } = await import('/src/lib/utils.js');
    const year = new Date().getFullYear();
    return {
      day: formatDay(new Date(year, 9, 13, 14, 5), 'en-US'),
      dayTime: formatDayTime(new Date(year, 9, 13, 14, 5), 'en-US'),
      otherYear: formatDayTime(new Date(year - 1, 0, 3, 9, 0), 'en-US'),
      expectedOtherYear: `Jan 3, ${year - 1}, 09:00`,
      invalid: formatDayTime('not a date', 'en-US'),
    };
  });
  expect(labels.day).toBe('Oct 13');
  expect(labels.dayTime).toBe('Oct 13, 14:05');
  expect(labels.otherYear).toBe(labels.expectedOtherYear);
  expect(labels.invalid).toBe('');
});

test('Explorer sticky panel controls share dimensions and use the interactive radius', async ({ page }) => {
  await page.goto('/explorer');
  await expect(page.locator('.directory-pagination')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clear filters' })).toHaveCount(0);
  await page.goto('/explorer?persona=student');
  await expect(page.locator('.directory-pagination')).toBeVisible();
  await waitForMotion(page);
  const home = page.locator('.app-sidebar').getByRole('link', { name: 'Home' });
  const explorerLink = page.locator('.app-sidebar').getByRole('link', { name: 'Explorer' });
  const homeHeight = await home.evaluate(element => element.getBoundingClientRect().height);
  for (const control of await page.locator('.directory-filter, .directory-search-panel .filter-control').all()) {
    const [height, radius] = await control.evaluate(element => {
      const style = getComputedStyle(element);
      return [element.getBoundingClientRect().height, style.borderRadius];
    });
    expect(height).toBe(homeHeight);
    expect(radius).toBe('10px');
  }
  const messagesLink = page.locator('.app-sidebar').getByRole('link', { name: 'Messages' });
  const [homeBox, explorerBox, messagesBox, searchRowBox, filterBox, clearBox] = await Promise.all([
    home.boundingBox(), explorerLink.boundingBox(), messagesLink.boundingBox(),
    page.locator('.directory-search-panel form').boundingBox(),
    page.locator('.directory-filter').first().boundingBox(),
    page.getByRole('button', { name: 'Clear filters' }).boundingBox(),
  ]);
  // Under the title the search row sits beside the first sidebar row; the
  // filters follow with a clear gap, and the clear action right under them.
  expect(Math.abs(searchRowBox.y - homeBox.y)).toBeLessThan(2);
  expect(filterBox.y - (searchRowBox.y + searchRowBox.height)).toBeCloseTo(8, 0);
  expect(clearBox.y - (filterBox.y + filterBox.height)).toBeLessThan(12);
  expect(messagesBox.y).toBeGreaterThan(explorerBox.y);
  expect(clearBox.height).toBeLessThan(explorerBox.height);
  await page.getByRole('button', { name: 'More filters' }).click();
  const languageFilter = page.getByRole('combobox', { name: 'Languages' });
  await expect(languageFilter).toHaveText('Languages');
  await languageFilter.click();
  await page.getByRole('option', { name: 'French' }).click();
  await page.getByRole('option', { name: 'Italian' }).click();
  await expect(languageFilter).toHaveText('French, Italian');
  expect(await languageFilter.locator('span').first().evaluate(value => value.scrollWidth <= value.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => new URLSearchParams(location.search).getAll('language'))).toEqual(['fr', 'it']);
  await page.getByRole('option', { name: 'French' }).click();
  await expect(languageFilter).toHaveText('Italian');
  await page.getByRole('option', { name: 'Italian' }).click();
  await expect(languageFilter).toHaveText('Languages');
  expect(await page.evaluate(() => new URLSearchParams(location.search).getAll('language'))).toEqual([]);
  await page.keyboard.press('Escape');
  await page.locator('.directory-filter').first().click();
  const option = page.locator('.directory-filter-option:visible').first();
  await expect(option).toBeVisible();
  await expect.poll(async () => (await option.boundingBox())?.height ?? 0).toBeCloseTo(homeHeight, 3);
  await expect(option).toHaveCSS('border-radius', '8px');
  await page.keyboard.press('Escape');
  const [searchBox, brandBox] = await Promise.all([
    page.locator('.page-title-row h1').boundingBox(),
    page.locator('.app-sidebar button[title="Close sidebar"]').first().boundingBox(),
  ]);
  expect(Math.abs(searchBox.y + searchBox.height / 2 - brandBox.y - brandBox.height / 2)).toBeLessThan(3);
  const edges = await page.locator('.directory-search-panel').evaluate(panel => {
    const pagination = panel.querySelector('.directory-pagination');
    const panelRect = panel.getBoundingClientRect();
    const paginationRect = pagination.getBoundingClientRect();
    return [panelRect.left, panelRect.right, paginationRect.left, paginationRect.right];
  });
  expect(edges[0]).toBeCloseTo(edges[2], 0);
  expect(edges[1]).toBeCloseTo(edges[3], 0);
  await page.setViewportSize({ width: 390, height: 700 });
  expect(await page.locator('.directory-search-panel').evaluate(panel => getComputedStyle(panel).position)).toBe('static');
});

test('Explorer keeps its clear action for active search and sort', async ({ page }) => {
  await page.goto('/explorer?q=finance');
  await expect(page.getByRole('button', { name: 'Clear filters' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByRole('button', { name: 'Clear filters' })).toHaveCount(0);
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

test('Quick reflection opens a card without shifting the profile and preserves drafts', async ({ page }) => {
  await page.goto('/profile');
  const [tabsBox, brandBox] = await Promise.all([
    page.locator('.page-title-row h1').boundingBox(),
    page.locator('.app-sidebar button[title="Close sidebar"]').first().boundingBox(),
  ]);
  expect(Math.abs(tabsBox.y + tabsBox.height / 2 - brandBox.y - brandBox.height / 2)).toBeLessThan(5);
  const trigger = page.getByRole('button', { name: 'Start check-in', exact: true, includeHidden: true });
  await expect(trigger).toBeVisible();
  await trigger.scrollIntoViewIfNeeded();
  const before = await trigger.boundingBox();
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Weekly check-in' });
  await expect(dialog).toBeVisible();
  const after = await trigger.boundingBox();
  expect(after.y).toBeCloseTo(before.y, 0);
  const support = dialog.getByRole('textbox', { name: 'What did you feel you needed support on this week?' });
  await support.fill('I would like help planning my next role.');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(support).toHaveValue('I would like help planning my next role.');
  await page.evaluate(() => { window.fixture.failNext = '/reflections'; });
  await dialog.getByRole('button', { name: 'Save reflection', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(support).toHaveValue('I would like help planning my next role.');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  expect(bounds.width).toBeLessThanOrEqual(390);
  await dialog.getByRole('button', { name: 'Save reflection', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();
  await trigger.click();
  await expect(support).toHaveValue('');
  await page.screenshot({ path: test.info().outputPath('quick-reflection-card.png'), animations: 'disabled' });
  await dialog.press('Escape');
  await expect(dialog).toBeHidden();
});

test('Profile tabs support keyboard navigation and history', async ({ page }) => {
  await page.goto('/profile');
  await expect(page).toHaveTitle('ment · Ask & Learn');
  const overview = page.getByRole('tab', { name: 'Overview', exact: true });
  await expect(overview).toHaveAttribute('aria-selected', 'true');
  await page.screenshot({ path: test.info().outputPath('profile-connected-desktop.png'), animations: 'disabled' });
  await overview.focus();
  await overview.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Skills', exact: true })).toBeFocused();
  await expect(page).toHaveURL(/tab=skills/);
  await page.getByRole('tab', { name: 'Skills', exact: true }).press('End');
  await expect(page.getByTestId('profile-tab-reflections')).toBeFocused();
  await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'profile-tab-reflections');
  await page.goBack();
  await expect(page.getByRole('tab', { name: 'Skills', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profile?tab=reflections');
  await expect(page.getByTestId('profile-tab-reflections')).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath('profile-connected-mobile.png'), animations: 'disabled' });
});

test('Profile skill filters share the navigation pill geometry', async ({ page }) => {
  await page.goto('/profile');
  await page.getByTestId('profile-tab-skills').click();
  expect(await page.locator(':root').evaluate(element => getComputedStyle(element).getPropertyValue('--background').trim())).toBe('#f7f7fb');
  const skillsType = await page.getByRole('heading', { name: 'Your strengths' }).evaluate(element => {
    const style = getComputedStyle(element);
    return { family: style.fontFamily, size: style.fontSize, weight: style.fontWeight };
  });
  const learnType = await page.getByRole('heading', { name: 'Areas to develop' }).evaluate(element => {
    const style = getComputedStyle(element);
    return { family: style.fontFamily, size: style.fontSize, weight: style.fontWeight };
  });
  const bodyFamily = await page.locator('body').evaluate(element => getComputedStyle(element).fontFamily);
  expect(skillsType).toEqual({ family: bodyFamily, size: '16px', weight: '600' });
  expect(learnType).toEqual(skillsType);
  const skillPanels = page.locator('.profile-tab-content .grid.items-start > div');
  expect(await page.locator(':root').evaluate(element => getComputedStyle(element).getPropertyValue('--panel-radius').trim())).toBe('1rem');
  await expect(skillPanels).toHaveCount(2);
  const [teaching, learning] = await skillPanels.all();
  expect(await teaching.locator('h3').evaluate(element => getComputedStyle(element).color)).toBe('rgb(30, 27, 58)');
  expect(await learning.locator('h3').evaluate(element => getComputedStyle(element).color)).toBe('rgb(30, 27, 58)');
  // Both sections belong to the shared Profile surface; only a divider separates them.
  expect(await teaching.evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await learning.evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  await expect(page.locator('.profile-tab-content')).toHaveCSS('view-transition-name', 'none');
  expect(await page.locator('.profile-tab-content').evaluate(element => getComputedStyle(element).animationName)).toBe('none');
  for (const tab of ['overview', 'availability', 'data', 'experience', 'reflections', 'skills']) {
    if (tab === 'availability') await page.locator('.profile-settings-link').click();
    if (tab === 'experience') await page.locator('.profile-settings-link').click();
    await page.getByTestId(`profile-tab-${tab}`).click();
    await expect(page.locator('.profile-tab-content')).toHaveCSS('animation-name', 'none');
    await expect(page.locator('.profile-tab-content')).toHaveCSS('view-transition-name', 'none');
  }
  const home = page.locator('.app-sidebar').getByRole('link', { name: 'Home' });
  const geometry = locator => locator.evaluate(element => {
    const style = getComputedStyle(element);
    return [element.getBoundingClientRect().height, style.borderRadius];
  });
  const expected = await geometry(home);
  for (const filter of await page.locator('.skill-cloud-filters button').all()) {
    expect(await geometry(filter)).toEqual(expected);
  }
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

test('Explorer shows profile-shaped skeletons until directory results load', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { window.fixture.holdLoads = ['/directory*']; });
  await page.locator('nav').getByRole('link', { name: 'Explorer' }).click();

  const skeletons = page.locator('.person-row-skeleton');
  const pagination = page.locator('.directory-pagination');
  try {
    await page.waitForFunction(() => window.fixture.pendingLoads.length > 0);
    await expect(skeletons).toHaveCount(6);
    await expect(skeletons.first()).toBeVisible();
    await expect(page.locator('.directory-results .person-row:not(.person-row-skeleton)')).toHaveCount(0);
    await expect(pagination).toBeVisible();
    await expect(pagination.locator('[data-slot="skeleton"]')).toHaveCount(4);
    await expect(pagination).not.toContainText('Showing');
    expect(await page.evaluate(() => Date.now() - Math.min(...window.fixture.heldLoadStartedAt))).toBeLessThan(900);
  } finally {
    await page.evaluate(() => {
      window.fixture.holdLoads = [];
      window.fixture.releasedLoadAt = Date.now();
      window.fixture.pendingLoads.splice(0).forEach(resolve => resolve());
    });
  }
  await expect(skeletons).toHaveCount(0);
  await expect(pagination).toContainText('Showing 1–1 of 1');
  await expect(page.locator('.directory-results .person-row:not(.person-row-skeleton)')).toHaveCount(1);
  expect(await page.evaluate(() => Date.now() - window.fixture.releasedLoadAt)).toBeLessThan(900);
});

test('Explorer keeps existing rows steady while another page loads', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { window.fixture.directoryTotal = 75; });
  await page.locator('nav').getByRole('link', { name: 'Explorer' }).click();
  const rows = page.locator('.directory-results .person-row:not(.person-row-skeleton)');
  await expect(rows).toHaveCount(1);
  await expect(page.locator('.directory-pagination')).toContainText('1/3');

  await page.evaluate(() => { window.fixture.holdLoads = ['/directory*']; });
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(rows).toHaveCount(1);
  await expect(page.locator('.person-row-skeleton')).toHaveCount(0);
  await expect(page.locator('.directory-results')).toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() => window.fixture.pendingLoads.splice(0).forEach(resolve => resolve()));
  await expect(page.locator('.directory-results')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.directory-pagination')).toContainText('2/3');
});

test('Explorer profile names stay anchored when the action shrinks', async ({ page }) => {
  await page.goto('/explorer');
  const actions = page.locator('.directory-results .person-row:not(.person-row-skeleton) .person-row-actions').first();
  const profileLink = page.locator('.directory-results .person-row-name').first();
  const rightAction = actions.locator(':scope > :last-child');
  await expect(profileLink).toBeVisible();
  const profileBefore = await profileLink.boundingBox();
  const actionBefore = await rightAction.boundingBox();
  await rightAction.evaluate(element => { element.style.width = '64px'; });
  const profileAfter = await profileLink.boundingBox();
  const actionAfter = await rightAction.boundingBox();
  expect(actionAfter.width).toBeLessThan(actionBefore.width);
  expect(profileAfter.x).toBeCloseTo(profileBefore.x, 0);
});

test('Explorer opens the same profile from the avatar and name', async ({ page }) => {
  for (const target of ['[aria-hidden="true"]', '.person-row-name']) {
    await page.goto('/explorer');
    const link = page.locator('.directory-profile-link').first();
    await expect(link).toBeVisible();
    const profilePath = await link.getAttribute('href');
    await link.locator(target).first().click();
    await expect(page).toHaveURL(new URL(profilePath, page.url()).href);
  }
});

test('Groups keeps its skeleton until the whole group list is ready', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { window.fixture.holdLoads = ['/groups']; });
  await page.locator('nav').getByRole('link', { name: 'Groups' }).click();

  const skeleton = page.locator('main [role="status"]');
  try {
    // The route fallback can appear before the Groups effect starts its request.
    await page.waitForFunction(() => window.fixture.pendingLoads.length > 0);
    await expect(skeleton).toBeVisible();
    await expect(page.locator('main article.person-row')).toHaveCount(0);
    expect(await page.evaluate(() => Date.now() - Math.min(...window.fixture.heldLoadStartedAt))).toBeLessThan(900);
  } finally {
    await page.evaluate(() => {
      window.fixture.holdLoads = [];
      window.fixture.releasedLoadAt = Date.now();
      window.fixture.pendingLoads.splice(0).forEach(resolve => resolve());
    });
  }
  await expect(skeleton).toHaveCount(0);
  await expect(page.locator('main article.person-row')).toContainText('Test Group');
  expect(await page.evaluate(() => Date.now() - window.fixture.releasedLoadAt)).toBeLessThan(900);
});

test('Home holds history and conversation controls in skeletons until both are ready', async ({ page }) => {
  await page.goto('/profile');
  await page.evaluate(() => { window.fixture.holdLoads = ['/sessions', '/discovery/threads*']; });
  await page.locator('nav').getByRole('link', { name: 'Home' }).click();

  const skeleton = page.locator('.discovery-home-skeleton');
  await page.waitForFunction(() => window.fixture.pendingLoads.length >= 2);
  await expect(skeleton).toBeVisible();
  await expect(skeleton.locator('[data-slot="skeleton"]')).toHaveCount(5);
  await expect(page.locator('.discovery-history, .discovery-connection-bubble')).toHaveCount(0);

  await page.evaluate(() => window.fixture.pendingLoads.splice(0, 1).forEach(resolve => resolve()));
  await expect(skeleton).toBeVisible();

  await page.evaluate(() => {
    window.fixture.holdLoads = [];
    window.fixture.pendingLoads.splice(0).forEach(resolve => resolve());
  });
  await expect(skeleton).toHaveCount(0);
  await expect(page.locator('.discovery-connection-bubble')).toHaveCount(4);
});

test('Home categories expand into chat cards before opening a conversation @responsive', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/conversations?session=1');
  await page.evaluate(() => {
    const base = window.fixture.sessions[0];
    window.fixture.sessions = [
      { ...base, id: 1, status: 'scheduled', scheduled_at: new Date(Date.now() - 86400000).toISOString() },
      { ...base, id: 2, status: 'pending', scheduled_at: null },
      { ...base, id: 3, status: 'scheduled', scheduled_at: new Date(Date.now() + 86400000).toISOString() },
      { ...base, id: 4, status: 'cancelled', scheduled_at: null },
    ].map(session => ({ ...session, mentor_id: `peer-${session.id}`, mentor: { id: `peer-${session.id}`, name: `Peer ${session.id}` }, title: `Request ${session.id}` }));
  });
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  const categories = page.getByRole('group', { name: 'Your connections' });
  await expect(categories.getByRole('button')).toHaveCount(4);
  for (const [label, peer, filter] of [['Needs you', 'Peer 1', 'needs'], ['Waiting', 'Peer 2', 'waiting'], ['Scheduled', 'Peer 3', 'scheduled'], ['Past', 'Peer 4', 'past']]) {
    const bubble = categories.getByRole('button', { name: new RegExp(`^${label}.*1$`) });
    await bubble.click();
    await expect(bubble).toHaveAttribute('aria-expanded', 'true');
    const panel = page.getByRole('region', { name: new RegExp(`^${label}`) });
    await expect(panel.getByRole('link')).toHaveCount(2);
    await expect(panel.getByRole('link', { name: 'View conversations', exact: true })).toHaveAttribute('href', `/conversations?filter=${filter}`);
    await expect(panel.getByRole('link', { name: `Open chat: ${peer}` })).toBeVisible();
    await expect(page).toHaveURL(new URL('/', page.url()).href);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const mainLeft = await page.locator('main').evaluate(element => element.getBoundingClientRect().left);
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();
  expect(await page.locator('main').evaluate(element => element.getBoundingClientRect().left)).toBeCloseTo(mainLeft, 0);
  await page.setViewportSize({ width: 320, height: 700 });
  const mobileConnections = page.getByRole('button', { name: /Your connections.*Needs you: 1/ });
  await expect(mobileConnections).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Your connections' })).toBeHidden();
  await mobileConnections.click();
  const mobilePanel = page.getByRole('dialog', { name: 'Your connections' });
  await expect(mobilePanel).toBeVisible();
  const needsButton = mobilePanel.getByRole('button', { name: 'Needs you 1', exact: true });
  expect((await needsButton.boundingBox()).height).toBeGreaterThanOrEqual(44);
  const badge = await needsButton.locator('strong').boundingBox();
  expect(badge.width).toBeGreaterThanOrEqual(30);
  expect(badge.height).toBeGreaterThanOrEqual(30);
  await expect(page.getByRole('region', { name: /^Past/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await categories.getByRole('button', { name: /^Past/ }).click();
  await expect(page.getByRole('region', { name: /^Past/ })).toHaveCount(0);
  await categories.getByRole('button', { name: /^Needs you/ }).click();
  await page.screenshot({ path: test.info().outputPath('conversation-bubbles.png'), animations: 'disabled' });
  await page.getByRole('link', { name: 'Open chat: Peer 1' }).click();
  await expect(page).toHaveURL(/\/conversations\?filter=needs&session=1$/);
  await expect(page.locator('.conversation-header strong')).toHaveText('Peer 1');
});

test('Home leaves the phone attention badge out when no action is due @responsive', async ({ page }) => {
  const phone = page.viewportSize().width <= 700;
  await page.goto('/groups');
  await expect(page.getByRole('heading', { name: 'Groups', level: 2 })).toBeVisible();
  await page.evaluate(() => {
    window.fixture.sessions = window.fixture.sessions.slice(0, 1).map(session => ({ ...session, status: 'cancelled', scheduled_at: null }));
  });
  if (phone) await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.locator('nav').getByRole('link', { name: 'Home', exact: true }).click();
  if (phone) await page.getByRole('button', { name: 'Your connections', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Your connections' }).getByRole('button', { name: 'Needs you 0', exact: true })).toBeVisible();
});

test('onboarding to discovery, request, acceptance, chat and meeting', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.fixture.setUser({ ...window.fixture.user, onboarding_complete: false }));
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByRole('button', { name: /^Skip/ }).click();
  await page.getByRole('textbox', { name: 'Full name' }).fill('Viewer Student');
  await page.getByRole('textbox', { name: 'Role title *' }).fill('Student');
  await page.getByLabel('Department *').click();
  await page.getByRole('option', { name: 'Finance', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'When can people reach you?' })).toBeVisible();
  await page.getByLabel('Weekly meeting limit').fill('3');
  await page.getByTestId('onboarding-accept-terms').check();
  await page.getByRole('button', { name: 'Finish & see my matches' }).click();
  await expect(page).toHaveURL(new URL('/', page.url()).href);
  // The availability chosen during onboarding is saved with the profile.
  expect(await page.evaluate(() => window.fixture.calls.some(call => call.method === 'put' && call.path === '/users/me'
    && call.body?.weekly_meeting_limit === 3 && call.body?.mentorship_paused === false))).toBe(true);
  const composer = page.getByRole('textbox', { name: 'Describe who could help' });
  await composer.fill('finance');
  await composer.press('Enter');
  await expect(page.getByText('Which finance skill would you like help with?')).toBeVisible();
  await composer.fill('Financial modelling');
  await composer.press('Enter');
  await page.getByRole('button', { name: 'Choose Peer Mentor' }).click();
  await page.getByTestId('discovery-motivation-skip').click();
  await page.getByRole('textbox', { name: 'Suggested draft' }).fill('Please help me with financial modelling.');
  // The invite has its own title on the card: suggested, editable and required.
  const inviteTitle = page.locator('.discovery-draft').getByRole('textbox', { name: 'Request title' });
  await expect(inviteTitle).not.toHaveValue('');
  await expect(inviteTitle).not.toHaveValue('finance');
  await inviteTitle.fill('');
  await expect(page.getByRole('button', { name: 'Send request', exact: true })).toBeDisabled();
  await inviteTitle.fill('Financial modelling basics');
  const draftBox = await page.locator('.discovery-draft').boundingBox();
  const draftTextareaStyle = await page.getByRole('textbox', { name: 'Suggested draft' }).evaluate(element => ({
    borderRadius: getComputedStyle(element).borderRadius,
    paddingLeft: getComputedStyle(element).paddingLeft,
  }));
  expect(draftTextareaStyle).toEqual({ borderRadius: '0px', paddingLeft: '0px' });
  const sendBox = await page.getByRole('button', { name: 'Send request', exact: true }).boundingBox();
  const backBox = await page.getByRole('button', { name: 'Back to matches' }).boundingBox();
  expect(Math.abs(draftBox.x + draftBox.width - sendBox.x - sendBox.width)).toBeLessThan(2);
  expect(backBox.x).toBeLessThan(sendBox.x);
  await page.getByRole('combobox', { name: 'What kind of support?' }).click();
  await page.getByRole('option', { name: 'Ongoing support' }).click();
  await expect(page.getByRole('combobox', { name: 'What kind of support?' })).toContainText('Ongoing support');
  await page.getByRole('button', { name: 'Send request', exact: true }).click();
  expect(await page.evaluate(() => window.fixture.calls.find(call => call.method === 'post' && call.path === '/sessions')?.body.follow_up_intent)).toBe('ongoing');
  expect(await page.evaluate(() => window.fixture.calls.find(call => call.method === 'post' && call.path === '/sessions')?.body.title)).toBe('Financial modelling basics');
  await page.getByRole('link', { name: 'Open chat', exact: true }).click();
  await expect(page.getByText('Please help me with financial modelling.', { exact: true })).toBeVisible();
  await expect(page.locator('.conversation-header')).not.toContainText('Financial modelling');
  await page.getByRole('button', { name: 'Request overview' }).click();
  await expect(page.getByRole('dialog')).toContainText('Peer Mentor');
  await expect(page.getByRole('dialog')).not.toContainText('Request title');
  await page.screenshot({ path: test.info().outputPath('request-overview.png'), animations: 'disabled' });
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Meeting actions' }).click();
  await page.getByRole('menuitem', { name: /^Withdraw request/ }).click();
  const withdrawDialog = page.getByRole('dialog');
  await expect(withdrawDialog.getByText('This will cancel the pending session request. You can start a new request later.')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.fixture.calls.some(call => call.method === 'put' && call.path === '/sessions/3' && call.body.status === 'cancelled'))).toBe(false);
  await withdrawDialog.getByRole('button', { name: 'Keep request' }).click();
  await expect(withdrawDialog).toBeHidden();
  const student = await page.evaluate(() => window.fixture.user);
  await page.evaluate(() => window.fixture.setUser({ ...window.fixture.peer, role: 'alumnus', onboarding_complete: true }));
  await page.getByRole('link', { name: 'Groups', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Groups', level: 2 })).toBeVisible();
  await page.locator('nav').getByRole('link', { name: /^Messages/ }).click();
  await page.getByRole('button', { name: /Viewer Student/ }).click();
  const requestCard = page.locator('.conversation-request-card');
  await requestCard.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Status' })).toContainText('Agree on a meeting time');
  await page.getByRole('region', { name: 'Status' }).getByRole('button', { name: 'Set meeting time' }).click();
  const future = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const scheduledAt = await page.evaluate(value => new Date(`${value}T14:00`).toISOString(), future);
  await page.getByLabel('New time', { exact: true }).fill(future);
  await page.getByLabel('Time', { exact: true }).selectOption('14:00');
  await page.getByRole('region', { name: 'Status' }).getByRole('button', { name: 'Propose time' }).click();
  await expect(page.getByRole('region', { name: 'Status' })).toContainText('Time proposed');
  await page.evaluate(student => window.fixture.setUser(student), student);
  await page.getByRole('link', { name: 'Groups', exact: true }).click();
  await page.locator('nav').getByRole('link', { name: /^Messages/ }).click();
  await page.getByRole('button', { name: /Peer Mentor/ }).click();
  await expect(page.getByRole('region', { name: 'Status' })).toContainText('Proposed ·');
  await page.getByRole('region', { name: 'Status' }).getByRole('button', { name: 'Accept time' }).click();
  await expect(page.getByRole('region', { name: 'Status' })).toContainText('Meeting ·');
  const message = page.getByRole('textbox', { name: 'Message', exact: true });
  await message.fill('Happy to help.');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.locator('.conversation-message').getByText('Happy to help.', { exact: true })).toBeVisible();
  await page.clock.setFixedTime(new Date(Date.now() + 3 * 86400000));
  await requestCard.getByRole('button', { name: 'Reflect now' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Useful conversation');
  await dialog.getByRole('radio').nth(3).click();
  // The student can say whether the meeting helped; it is optional.
  await dialog.getByTestId('meeting-benefit').getByRole('button', { name: 'Yes' }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.benefits)).toEqual([{ path: '/sessions/3/benefit', answer: 'yes' }]);
  // Meeting feedback closes cleanly. The separate weekly check-in remains optional in Profile.
  await expect(page).toHaveURL(/\/(?:conversations|c\/)/);
  await expect(page.getByRole('link', { name: 'Update profile skills' })).toHaveAttribute('href', '/profile?checkin=1');
  await expect(dialog).toBeHidden();
  await expect(page.locator('.conversation-header')).toContainText('Waiting for their reflection');
  await page.getByRole('button', { name: 'Meeting actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await expect(dialog.getByRole('textbox')).toHaveValue('Useful conversation');
  await dialog.getByRole('textbox').fill('Updated reflection');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const saves = await page.evaluate(() => window.fixture.calls.filter(c => c.method === 'put' && c.path === '/sessions/3').map(c => c.body));
  expect(saves).toEqual([{ status: 'scheduled' }, { scheduled_at: scheduledAt }, { respond_time: true, proposal_revision: expect.any(String) }, { status: 'completed', reflection: 'Useful conversation', mentee_rating: 4 }, { reflection: 'Updated reflection', mentee_rating: 4 }]);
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

test('all profile sections stay visible at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.evaluate(() => { window.fixture.capacity = { weekly_limit: 2, monthly_limit: 5, weekly_booked: 1, monthly_booked: 1 }; });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.locator('.app-sidebar').getByRole('link', { name: 'My profile' }).click();
  const tabs = page.locator('.profile-tabs');
  const tabBounds = await tabs.boundingBox();
  expect(await tabs.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  for (const section of ['overview', 'skills', 'experience', 'reflections']) {
    const target = tabs.getByTestId(`profile-tab-${section}`);
    await target.click();
    await expect(target).toBeInViewport();
    await expect(target).toHaveAttribute('aria-selected', 'true');
    const bounds = await target.boundingBox();
    expect(bounds.y).toBeGreaterThanOrEqual(tabBounds.y);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(tabBounds.y + tabBounds.height);
    expect(bounds.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(tabs.getByTestId('profile-tab-availability')).toHaveAttribute('aria-selected', 'true');
  await tabs.getByTestId('profile-tab-data').click();
  await expect(page).toHaveURL(/tab=data/);
  await tabs.getByTestId('profile-tab-availability').click();
  const availabilityStatus = page.getByTestId('availability-status');
  const pause = page.getByTestId('toggle-availability');
  await expect(availabilityStatus).toBeVisible();
  await expect(pause).toBeVisible();
  // A switch, on while available; where notifications go sits below the capacity limits.
  await expect(pause).toHaveAttribute('role', 'switch');
  await expect(pause).toHaveAttribute('aria-checked', 'true');
  expect((await pause.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => !!(document.querySelector('[data-testid="save-availability"]').compareDocumentPosition(document.querySelector('input[type="email"]')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  expect(await availabilityStatus.evaluate(element => {
    const status = element.getBoundingClientRect();
    const button = document.querySelector('[data-testid="toggle-availability"]').getBoundingClientRect();
    return Math.abs(status.top + status.height / 2 - button.top - button.height / 2);
  })).toBeLessThan(3);
  const weeklyFill = page.getByTestId('capacity-fill-weekly');
  const monthlyFill = page.getByTestId('capacity-fill-monthly');
  await expect(weeklyFill).toHaveCSS('animation-name', 'capacityFill');
  await expect(monthlyFill).toHaveCSS('animation-name', 'capacityFill');
  expect(await weeklyFill.evaluate(element => element.style.width)).toBe('50%');
  expect(await monthlyFill.evaluate(element => element.style.width)).toBe('20%');
});

test('Availability groups the switch and meters without hiding their controls @responsive', async ({ page }) => {
  await page.addInitScript(() => {
    window.fixture.capacity = { weekly_limit: 2, monthly_limit: 5, weekly_booked: 1, monthly_booked: 2 };
  });
  await page.goto('/profile?tab=availability');
  const toggle = page.getByRole('switch', { name: 'Accept new requests' });
  const limits = page.getByRole('region', { name: 'Meeting limits' });
  const weekly = limits.getByRole('meter', { name: 'Per week' });
  const monthly = limits.getByRole('meter', { name: 'Per month' });
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(weekly).toHaveAttribute('aria-valuetext', '1 of 2 booked');
  await expect(monthly).toHaveAttribute('aria-valuenow', '40');
  expect((await toggle.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect((await monthly.boundingBox()).y).toBeGreaterThan((await weekly.boundingBox()).y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('availability-status')).toHaveText('New requests are paused');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await limits.getByRole('spinbutton', { name: 'Weekly meeting limit' }).fill('4');
  await expect(weekly).toHaveAttribute('aria-valuenow', '25');
  await limits.getByRole('button', { name: 'Save capacity' }).click();
  await expect(weekly).toHaveAttribute('aria-valuetext', '1 of 4 booked');
  await expect.poll(() => page.evaluate(() => window.fixture.capacity.weekly_limit)).toBe(4);
});

test('Confirmation keeps the safe action focused and becomes a bottom sheet on phones @responsive', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window.fixture.sessions[0], { status: 'scheduled', scheduled_at: new Date(Date.now() - 86400000).toISOString() });
  });
  await page.goto('/conversations?session=1');
  const actions = page.getByRole('button', { name: 'Meeting actions' });
  await actions.click();
  const didNotMeet = page.getByRole('menuitem', { name: /^We didn't meet/ });
  await didNotMeet.click();
  const dialog = page.getByRole('dialog');
  const cancel = dialog.getByRole('button', { name: 'Keep meeting', exact: true });
  await expect(cancel).toBeFocused();
  if (page.viewportSize().width <= 700) {
    const box = await dialog.boundingBox();
    expect(page.viewportSize().height - box.y - box.height).toBeLessThanOrEqual(14);
    const commit = dialog.getByRole('button', { name: 'Mark as not held', exact: true });
    await expect.poll(async () => (await commit.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  await cancel.click();
  await expect(dialog).toBeHidden();
  await expect(actions).toBeVisible();
  expect(await page.evaluate(() => window.fixture.sessions[0].status)).toBe('scheduled');
});

test('Route changes do not fade or shift page content', async ({ page }) => {
  await page.goto('/profile');
  const content = page.locator('.app-main > div');
  const leftBefore = await content.evaluate(element => element.getBoundingClientRect().left);
  await page.locator('.app-sidebar').getByRole('link', { name: 'Groups' }).click();
  await expect(page).toHaveURL(/\/groups$/);
  await expect(page.locator('.page-transition')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.page-transition')).toHaveCSS('opacity', '1');
  const leftAfter = await content.evaluate(element => element.getBoundingClientRect().left);
  expect(Math.abs(leftAfter - leftBefore)).toBeLessThan(1);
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
  const trigger = page.getByRole('button', { name: 'Meeting actions' });
  await trigger.click();
  const requestItem = page.getByRole('menuitem', { name: 'Request another session' });
  await expect(requestItem).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Request overview' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'View profile' })).toBeVisible();
  expect((await requestItem.boundingBox()).y).toBeLessThan((await trigger.boundingBox()).y);
  await requestItem.click();
  const dialog = page.getByRole('dialog', { name: 'Request session' });
  await expect(dialog).toBeVisible();
});

test('pending request actions explain the follow-up gate and allow editing before a reply', async ({ page }) => {
  await page.goto('/conversations?session=1');
  await page.evaluate(() => {
    Object.assign(window.fixture.sessions[0], { status: 'pending', scheduled_at: null, pre_session_question: 'Original focus' });
    window.dispatchEvent(new Event('focus'));
  });
  await page.getByRole('button', { name: 'Meeting actions' }).click();
  const followUp = page.getByRole('menuitem', { name: /Request another session/ });
  await expect(followUp).toBeDisabled();
  await expect(followUp).toContainText('Wait for a reply or withdraw');
  await page.getByRole('menuitem', { name: 'Edit request' }).click();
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
  await page.getByRole('button', { name: 'Meeting actions' }).click();
  const followUp = page.getByRole('menuitem', { name: /Request another session/ });
  await expect(followUp).toBeDisabled();
  await expect(followUp).toContainText('Add your meeting reflection first.');
  await expect(page.getByRole('menuitem', { name: 'Reflect now' })).toBeEnabled();
});

test.describe('phone chat interaction polish', () => {
  test.use({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });

  test('chat controls fit on a phone and retain comfortable hit targets', async ({ page }) => {
    await page.goto('/conversations?session=1');
    const header = page.locator('.conversation-header');
    const field = page.getByRole('textbox', { name: 'Message', exact: true });
    const send = page.getByRole('button', { name: 'Send message', exact: true });
    await expect(header).toBeVisible();
    await expect(send).toBeDisabled();
    await expect(field).toHaveAttribute('enterkeyhint', 'send');
    for (const control of [header.locator('.conversation-back'), header.locator('.conversation-peer-link'), send]) {
      const box = await control.boundingBox();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await field.fill('Mobile touch draft');
    await send.tap();
    await expect(page.locator('.conversation-messages').getByText('Mobile touch draft')).toBeVisible();
    await expect(send).toBeDisabled();
  });

  test('reduced motion keeps press feedback without shrinking', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/conversations?session=1');
    const send = page.getByRole('button', { name: 'Send message', exact: true });
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Hold the button');
    const box = await send.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    try {
      await expect(send).toHaveCSS('scale', '1');
      await expect(send).toHaveCSS('filter', 'brightness(0.9)');
    } finally {
      await page.mouse.move(0, 0);
      await page.mouse.up();
    }
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('Hold the button');
  });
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

  await page.getByRole('button', { name: 'Meeting actions' }).click();
  await page.getByRole('menuitem', { name: /^Withdraw request/ }).click();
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

test('a profile opened from chat results leads back to the same results', async ({ page }) => {
  await page.goto('/');
  const composer = page.getByRole('textbox', { name: 'Describe who could help' });
  await composer.fill('finance');
  await composer.press('Enter');
  await expect(page.getByText('Which finance skill would you like help with?')).toBeVisible();
  await composer.fill('Financial modelling');
  await composer.press('Enter');
  const choose = page.getByRole('button', { name: 'Choose Peer Mentor' });
  await expect(choose).toBeVisible();

  await page.getByRole('link', { name: 'View profile' }).click();
  await expect(page).toHaveURL(/\/profile\/peer\?from=chat&thread=thread$/);
  await page.getByRole('button', { name: 'Back to chat' }).click();
  await expect(page).toHaveURL(/\/\?thread=thread$/);
  await expect(choose).toBeVisible();

  // The browser's own back button returns to the same results too.
  await page.getByRole('link', { name: 'View profile' }).click();
  await expect(page).toHaveURL(/\/profile\/peer/);
  await page.goBack();
  await expect(choose).toBeVisible();
});

test('a suggested choice under a question sends it as the reply', async ({ page }) => {
  await page.goto('/');
  const composer = page.getByRole('textbox', { name: 'Describe who could help' });
  await composer.fill('finance');
  await composer.press('Enter');
  const choice = page.getByRole('button', { name: 'Financial modelling', exact: true });
  await expect(choice).toBeVisible();
  await choice.click();
  await expect(page.locator('.discovery-user-bubble', { hasText: 'Financial modelling' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose Peer Mentor' })).toBeVisible();
  await expect(choice).toHaveCount(0);
});

test('earlier results in the conversation can be reopened', async ({ page }) => {
  await page.goto('/');
  const composer = page.getByRole('textbox', { name: 'Describe who could help' });
  await composer.fill('finance');
  await composer.press('Enter');
  await expect(page.getByText('Which finance skill would you like help with?')).toBeVisible();
  await composer.fill('Financial modelling');
  await composer.press('Enter');
  await expect(page.getByRole('button', { name: 'Choose Peer Mentor' })).toHaveCount(1);
  await composer.fill('someone with more experience');
  await composer.press('Enter');
  const reopen = page.getByRole('button', { name: 'Show this person again' });
  await expect(reopen).toBeVisible();
  await reopen.click();
  await expect(page.getByRole('button', { name: 'Choose Peer Mentor' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Hide these people' }).click();
  await expect(page.getByRole('button', { name: 'Choose Peer Mentor' })).toHaveCount(1);
});

test('a person shown again after a follow-up is marked as shown before', async ({ page }) => {
  await page.goto('/');
  const composer = page.getByRole('textbox', { name: 'Describe who could help' });
  await composer.fill('finance');
  await composer.press('Enter');
  await expect(page.getByText('Which finance skill would you like help with?')).toBeVisible();
  await composer.fill('Financial modelling');
  await composer.press('Enter');
  await expect(page.getByRole('button', { name: 'Choose Peer Mentor' })).toBeVisible();
  await expect(page.locator('.discovery-seen-badge')).toHaveCount(0);
  await composer.fill('someone with more experience');
  await composer.press('Enter');
  await expect(page.locator('.discovery-reveal .discovery-seen-badge')).toHaveText('Shown before');
});

test('a failed availability save keeps the user on onboarding until it succeeds', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.fixture.setUser({ ...window.fixture.user, onboarding_complete: false }));
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByRole('button', { name: /^Skip/ }).click();
  await page.getByRole('textbox', { name: 'Full name' }).fill('Viewer Student');
  await page.getByRole('textbox', { name: 'Role title *' }).fill('Student');
  await page.getByLabel('Department *').click();
  await page.getByRole('option', { name: 'Finance', exact: true }).click();
  for (let step = 0; step < 3; step++) await page.getByRole('button', { name: 'Continue', exact: true }).click();
  const availability = page.getByRole('heading', { name: 'When can people reach you?' });
  await expect(availability).toBeVisible();
  await page.getByTestId('onboarding-accepts-requests').uncheck();
  await page.evaluate(() => { window.fixture.failPut = '/users/me'; });
  await page.getByTestId('onboarding-accept-terms').check();
  await page.getByRole('button', { name: 'Finish & see my matches' }).click();
  // The failure is said aloud, nothing is shown as saved and nobody leaves the step.
  await expect(page.getByText('Your availability could not be saved. Try again.')).toBeVisible();
  // Onboarding is not completed behind the user's back: the profile is not submitted yet.
  expect(await page.evaluate(() => window.fixture.calls.some(call => call.path === '/users/me/onboarding'))).toBe(false);
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(availability).toBeVisible();
  await expect(page.getByTestId('onboarding-accepts-requests')).not.toBeChecked();
  // Trying again saves the choice, then the profile, once.
  await page.getByTestId('onboarding-accept-terms').check();
  await page.getByRole('button', { name: 'Finish & see my matches' }).click();
  await expect(page).toHaveURL(new URL('/', page.url()).href);
  const calls = await page.evaluate(() => window.fixture.calls.filter(call => call.path === '/users/me/onboarding' || (call.method === 'put' && call.path === '/users/me')));
  expect(calls.filter(call => call.path === '/users/me/onboarding')).toHaveLength(1);
  const saves = calls.filter(call => call.method === 'put');
  expect(saves).toHaveLength(2);
  expect(saves.at(-1).body.mentorship_paused).toBe(true);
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

test('older check-ins lead with two suggestions a side and keep the rest one tap away', async ({ page }) => {
  await page.goto('/profile');
  await page.evaluate(() => {
    window.fixture.reflections = [
      { id: 1, created_at: '2026-01-05T10:00:00Z', support_needed: 'Legacy leadership entry', managed_well: 'connect with new people', applied: false, classifier_source: 'mistral:fixture',
        extracted_gaps: ['leadership', 'strategic_planning', 'team_cohesion', 'conflict_resolution', 'vision_articulation'],
        extracted_strengths: ['social_skills', 'networking', 'adaptability', 'collaboration', 'empathy'] },
      { id: 2, created_at: '2026-01-12T10:00:00Z', support_needed: 'Focused new entry', managed_well: '', applied: false, classifier_source: 'mistral:fixture',
        extracted_gaps: ['public speaking'], extracted_strengths: [] },
    ];
  });
  await page.getByTestId('profile-tab-reflections').click();
  await page.getByRole('button', { name: /Legacy leadership entry/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Weekly check-in' });
  const box = await dialog.boundingBox();
  const viewport = page.viewportSize();
  expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(3);
  expect(Math.abs(box.y + box.height / 2 - viewport.height / 2)).toBeLessThan(3);
  await dialog.getByRole('button', { name: 'Review suggestions' }).click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(4);
  await expect(dialog.getByRole('checkbox', { name: 'strategic planning' })).toBeChecked();
  await expect(dialog.getByRole('button', { name: 'Add 4 to my skills' })).toBeVisible();
  // Nothing was deleted: the other six are there, unticked, for whoever wants them.
  await dialog.getByTestId('reflection-show-more').click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(10);
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(4);
  await expect(dialog.getByRole('checkbox', { name: 'vision articulation' })).not.toBeChecked();
  await dialog.getByRole('checkbox', { name: 'empathy' }).check();
  await expect(dialog.getByRole('button', { name: 'Add 5 to my skills' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: /Focused new entry/ }).click();
  await dialog.getByRole('button', { name: 'Review suggestions' }).click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(1);
  await expect(dialog.getByTestId('reflection-show-more')).toHaveCount(0);
});

test('removing a long skill keeps the popup footer usable on a phone', async ({ page }) => {
  const skill = 'Cross-functional stakeholder management and executive communication';
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/');
  await page.evaluate(name => {
    window.fixture.profile = { ...window.fixture.user, career: [], skills: [{ id: 1, skill: name, type: 'wants_to_learn' }] };
  }, skill);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.locator('.app-sidebar').getByRole('link', { name: 'My profile' }).click();
  await page.getByTestId('profile-tab-skills').click();
  await page.getByRole('button', { name: skill, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(skill);
  // The button says only "Remove"; the skill it removes is in its accessible name.
  const remove = dialog.getByRole('button', { name: `Remove ${skill}` });
  await expect(remove).toHaveText('Remove');
  const done = dialog.getByRole('button', { name: 'Done', exact: true });
  const [removeBox, doneBox, dialogBox] = await Promise.all([remove.boundingBox(), done.boundingBox(), dialog.boundingBox()]);
  expect(removeBox.x + removeBox.width).toBeLessThanOrEqual(doneBox.x);
  expect(doneBox.x + doneBox.width).toBeLessThanOrEqual(dialogBox.x + dialogBox.width);
  expect(Math.abs(removeBox.y - doneBox.y)).toBeLessThan(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('the landing page carries no unexplained folio labels', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.fixture.setUser(null));
  await page.goto('/');
  await expect(page).toHaveURL(new URL('/', page.url()).href);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText(/MENT \/ 0\d/)).toHaveCount(0);
  await expect(page.locator('.landing-hero-index, .landing-preview-folio')).toHaveCount(0);
});

test('pending join requests show on Groups in the sidebar', async ({ page }) => {
  await page.goto('/');
  const badge = page.getByTestId('nav-groups-requests-badge');
  await expect(badge).toHaveCount(0);
  await page.evaluate(() => { window.fixture.unread.groupRequests = 2; window.fixture.setUser({ ...window.fixture.user }); });
  await expect(badge).toHaveText('2');
  await expect(badge).toHaveAccessibleName('2 join requests');
});

test('leaving a group asks in the app, not in a browser box', async ({ page }) => {
  let nativeDialogs = 0;
  page.on('dialog', dialog => { nativeDialogs++; dialog.dismiss(); });
  await page.goto('/');
  await page.evaluate(() => { window.fixture.groups.push({ id: 8, name: 'Chess Club', joined: true, is_owner: false, member_count: 5 }); });
  await page.locator('.app-sidebar').getByRole('link', { name: 'Groups' }).click();
  await page.locator('main article.person-row').filter({ hasText: 'Chess Club' }).getByRole('button', { name: 'Group info' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Leave', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Chess Club');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(nativeDialogs).toBe(0);
  expect(await page.evaluate(() => window.fixture.calls.some(call => call.method === 'delete'))).toBe(false);
});

// One step from the Home chat's opening to an editable invite for Peer Mentor.
async function draftHomeInvite(page) {
  await page.goto('/');
  const composer = page.getByRole('textbox', { name: 'Describe who could help' });
  await composer.fill('finance');
  await composer.press('Enter');
  await expect(page.getByText('Which finance skill would you like help with?')).toBeVisible();
  await composer.fill('Financial modelling');
  await composer.press('Enter');
  await page.getByRole('button', { name: 'Choose Peer Mentor' }).click();
  await page.getByTestId('discovery-motivation-skip').click();
  const draft = page.getByRole('textbox', { name: 'Suggested draft' });
  await draft.fill('First wording.');
  return {
    draft,
    title: page.locator('.discovery-draft').getByRole('textbox', { name: 'Request title' }),
    send: page.getByRole('button', { name: 'Send request', exact: true }),
    posts: () => page.evaluate(() => window.fixture.calls.filter(call => call.method === 'post' && call.path === '/sessions').map(call => call.body)),
    created: () => page.evaluate(() => window.fixture.sessions.filter(session => session.idempotency_key).length),
  };
}

test('a Home request that failed without an answer is retried unchanged', async ({ page }) => {
  const invite = await draftHomeInvite(page);
  await page.evaluate(() => { window.fixture.failNext = '/sessions'; });
  await invite.send.click();
  // A dropped connection is described in words, never as the browser's own error text.
  await expect(page.getByRole('alert')).toHaveText('We could not complete that request. Please try again.');
  // The first attempt may have been saved, so it cannot be reworded before the retry.
  await expect(invite.draft).toBeDisabled();
  await expect(invite.title).toBeDisabled();
  // Nor replaced: a new draft on screen would not be the message the retry sends.
  await expect(page.getByRole('button', { name: 'Regenerate' })).toBeDisabled();
  await invite.send.click();
  await expect(page.getByRole('link', { name: 'Open chat', exact: true })).toBeVisible();
  const posts = await invite.posts();
  expect(posts).toHaveLength(2);
  expect(posts[1]).toEqual(posts[0]);
  expect(await invite.created()).toBe(1);
  // The request names the search it came from; the server links them, so no
  // second call is made that could fail and leave the search looking unsent.
  expect(posts[0].thread_id).toBe('thread');
  expect(await page.evaluate(() => window.fixture.calls.some(call => call.method === 'put' && call.path === '/discovery/threads/thread' && call.body?.archived === true))).toBe(false);
});

test('a Home request that was saved but whose answer was lost is not sent twice', async ({ page }) => {
  const invite = await draftHomeInvite(page);
  await page.evaluate(() => { window.fixture.failAfterCommit = '/sessions'; });
  await invite.send.click();
  await expect(invite.draft).toBeDisabled();
  expect(await invite.created()).toBe(1);
  await invite.send.click();
  await expect(page.getByRole('link', { name: 'Open chat', exact: true })).toBeVisible();
  // The retry found the request already made: still one on the server.
  expect(await invite.created()).toBe(1);
  const posts = await invite.posts();
  expect(posts[1].idempotency_key).toBe(posts[0].idempotency_key);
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

test('a Home request the server refused can be edited and sent as a new one', async ({ page }) => {
  const invite = await draftHomeInvite(page);
  // A refusal the app has no sentence for shows the general message, not the code.
  await page.evaluate(() => { window.fixture.refuseNext = { path: '/sessions', code: 'some_new_rule' }; });
  await invite.send.click();
  await expect(page.getByRole('alert')).toHaveText('We could not complete that request. Please try again.');
  // A known refusal says what happened.
  await page.evaluate(() => { window.fixture.refuseNext = { path: '/sessions', code: 'recipient_weekly_limit' }; });
  await invite.send.click();
  await expect(page.getByRole('alert')).toHaveText('This person has reached their limit for this week. Try again next week.');
  // Nothing was saved, so the wording is the user's to change.
  await expect(invite.draft).toBeEnabled();
  await expect(invite.title).toBeEnabled();
  expect(await invite.created()).toBe(0);
  await invite.draft.fill('Second wording.');
  await invite.send.click();
  await expect(page.getByRole('link', { name: 'Open chat', exact: true })).toBeVisible();
  const posts = await invite.posts();
  expect(posts[2].message).toBe('Second wording.');
  expect(new Set(posts.map(post => post.idempotency_key)).size).toBe(3);
  expect(await invite.created()).toBe(1);
});

test('choosing a skill suggestion saves it once, whether the save is fast, slow or fails', async ({ page }) => {
  await page.goto('/profile?tab=skills');
  const input = page.getByRole('combobox', { name: 'Add a skill you want to learn' });
  const saves = () => page.evaluate(() => window.fixture.calls.filter(call => call.path === '/users/me/skills/batch').map(call => call.body.skills.map(skill => skill.skill)));
  for (const [label, skillSave, fails] of [
    ['fast failure', { fail: true }, true],
    ['slow failure', { fail: true, delay: 500 }, true],
    ['success', { delay: 200 }, false],
  ]) {
    const before = (await saves()).length;
    await page.evaluate(mode => { window.fixture.skillSave = mode; }, skillSave);
    await input.fill('');
    await input.fill('lead');
    await page.getByRole('option', { name: /leadership/ }).click();
    // Leaving the field, as people do, must not submit anything more.
    await page.getByRole('heading', { name: 'Areas to develop' }).click();
    if (fails) {
      await expect(page.getByRole('alert').first()).toBeVisible();
      // What was chosen stays in the box for the user to retry; the letters typed do not.
      await expect(input).toHaveValue('leadership');
    } else {
      await expect(page.getByRole('button', { name: 'leadership', exact: true })).toBeVisible();
      await expect(input).toHaveValue('');
    }
    await page.waitForTimeout(400);
    const made = (await saves()).slice(before);
    expect(made, label).toHaveLength(1);
    expect(made[0], label).toEqual(['leadership']);
  }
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

// In-app navigation: the fixture is rebuilt on a full page load.
const visit = (page, path) => page.evaluate(to => { history.pushState({}, '', to); dispatchEvent(new PopStateEvent('popstate')); }, path);

test('a slow profile answer does not replace the profile opened after it', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { window.fixture.holdLoads = ['/users/peer']; });
  await visit(page, '/profile/peer');
  await expect.poll(() => page.evaluate(() => window.fixture.pendingLoads.length)).toBeGreaterThan(0);
  // Same route, another person: the page is reused, so only the load itself can tell them apart.
  await visit(page, '/profile/viewer');
  await expect(page.locator('main')).toContainText('Viewer Student');
  // The first profile's answer arrives only now, after the user has moved on.
  await page.evaluate(() => { window.fixture.holdLoads = []; window.fixture.pendingLoads.splice(0).forEach(resolve => resolve()); });
  await page.waitForTimeout(400);
  await expect(page.locator('main')).toContainText('Viewer Student');
  await expect(page.locator('main')).not.toContainText('Peer Mentor');
});

test('a department a CV import brings in is kept as written, never turned into "Other"', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.fixture.ingestProposed = { job_title: 'Researcher', department: '', bio: 'Built useful systems.', can_teach: [], wants_to_learn: [],
      career_history: [{ role_title: 'Researcher', department: 'Research & Development' }, { role_title: 'Analyst', department: 'finance' }] };
    window.fixture.setUser({ ...window.fixture.user, onboarding_complete: false });
  });
  await page.getByRole('checkbox').check();
  await page.locator('input[type="file"]').setInputFiles({ name: 'resume.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 synthetic CV') });
  await expect(page.getByRole('heading', { name: /Your background/i })).toBeVisible();
  // Shown as its own choice, and still there in the list next to the standard ones.
  const first = page.getByLabel('Department *').first();
  await expect(first).toContainText('Research & Development');
  await first.click();
  await expect(page.getByRole('option', { name: 'Research & Development', exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Other', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByTestId('onboarding-accept-terms').check();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.calls.find(call => call.path === '/users/me/onboarding')?.body.career.map(entry => entry.department)))
    .toEqual(['Research & Development', 'Finance']);
});

async function finishOnboarding(page) {
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByRole('button', { name: /^Skip/ }).click();
  await page.getByRole('textbox', { name: 'Role title *' }).fill('Analyst');
  await page.getByLabel('Department *').click();
  await page.getByRole('option', { name: 'Finance', exact: true }).click();
  for (let step = 0; step < 3; step++) await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByTestId('onboarding-accept-terms').check();
  await page.getByRole('button', { name: /^Finish/ }).click();
}

test('an alumnus who finishes onboarding lands in Messages', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.fixture.setUser({ ...window.fixture.user, role: 'alumnus', onboarding_complete: false }));
  await finishOnboarding(page);
  await expect(page).toHaveURL(/\/conversations$/);
});

test('finishing onboarding returns the user to the page they were headed for', async ({ page }) => {
  await page.goto('/');
  await page.locator('nav').getByRole('link', { name: 'Explorer' }).click();
  await expect(page).toHaveURL(/\/explorer$/);
  await expect(page.getByRole('heading', { name: 'Explorer', exact: true })).toBeVisible();
  await page.evaluate(() => window.fixture.setUser({ ...window.fixture.user, role: 'alumnus', onboarding_complete: false }));
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect.poll(() => page.evaluate(() => history.state?.usr?.returnTo)).toBe('/explorer');
  await finishOnboarding(page);
  await expect(page).toHaveURL(/\/explorer$/);
});

test('Groups keeps its list on screen while it refreshes', async ({ page }) => {
  await page.goto('/');
  await page.locator('nav').getByRole('link', { name: 'Groups' }).click();
  const group = page.locator('main article.person-row');
  await expect(group).toContainText('Test Group');
  await page.evaluate(() => { window.fixture.holdLoads = ['/groups']; window.dispatchEvent(new Event('focus')); });
  await expect.poll(() => page.evaluate(() => window.fixture.pendingLoads.length)).toBeGreaterThan(0);
  // The reload is in flight: the list stays and no skeleton takes its place.
  await expect(group).toContainText('Test Group');
  await expect(page.locator('main [role="status"]')).toHaveCount(0);
  await page.evaluate(() => { window.fixture.holdLoads = []; window.fixture.pendingLoads.splice(0).forEach(resolve => resolve()); });
});

test('a paused mentor shows a readable return date', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => Object.assign(window.fixture.peer, { mentorship_available: false, mentorship_unavailable_until: `${new Date().getFullYear() + 1}-03-09` }));
  await visit(page, '/profile/peer');
  // Day and month order follow the reader's language; the raw 2027-03-09 never shows.
  await expect(page.getByText(/^Not available for new requests until (9 Mar|Mar 9),? \d{4}$/)).toBeVisible();
});

test('a CV uploaded on the Experience tab is reviewed and edited before anything is saved', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.fixture.profile = { ...window.fixture.user, department: 'Engineering', current_role: 'Engineer', bio: 'My old bio.', location: 'Paris',
      career: [{ id: 1, role: 'Engineer', department: 'Engineering' }], skills: [{ id: 5, skill: 'Architecture', type: 'can_teach', example_project: '' }], skillProgress: [] };
    window.fixture.ingestProposed = { job_title: 'Analyst', department: 'Finance', bio: 'A new bio from the CV.', location: 'Paris', can_teach: [], wants_to_learn: ['Negotiation'],
      career_history: [{ role_title: 'Analyst', department: 'Finance', company: 'Acme', start_year: '2022' }, { role_title: 'Intern', department: 'Finance', company: 'Beta' }] };
  });
  const saves = () => page.evaluate(() => window.fixture.calls.filter(call => call.path === '/users/me/onboarding').map(call => call.body));
  // One button on the page; consent, upload and review live in the pop-up.
  const uploadCv = async () => {
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Update from CV' }).click();
    await page.getByRole('dialog').getByRole('checkbox').check();
    await page.locator('input[type="file"]').setInputFiles({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 synthetic CV') });
  };
  await visit(page, '/profile?tab=experience');
  await uploadCv();
  const review = page.getByTestId('cv-review');
  // What the file suggests is shown, with what it would replace, and nothing is saved yet.
  await expect(review).toContainText('Applying replaces the experience on your profile (1 today)');
  await expect(review).toContainText('On your profile now: My old bio.');
  await expect(review.getByRole('textbox', { name: 'Role title *' })).toHaveCount(2);
  expect(await saves()).toEqual([]);
  // Discarding leaves the profile alone.
  await review.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(review).toHaveCount(0);
  expect(await saves()).toEqual([]);

  // Second time: edit one entry, drop the other, change the bio, then apply.
  await uploadCv();
  await review.getByRole('textbox', { name: 'Role title *' }).first().fill('Senior Analyst');
  await review.getByRole('button', { name: 'Remove', exact: true }).last().click();
  await review.getByRole('textbox', { name: 'Short bio' }).fill('My edited bio.');
  await review.getByRole('button', { name: 'Apply CV suggestions' }).click();
  await expect.poll(async () => (await saves()).length).toBe(1);
  const [saved] = await saves();
  expect(saved.career.map(entry => [entry.role, entry.company, entry.start_year])).toEqual([['Senior Analyst', 'Acme', 2022]]);
  expect(saved.bio).toBe('My edited bio.');
  expect(saved.wants_to_learn).toEqual(['Negotiation']);
  // The file named no teaching skills, so the ones on the profile are kept.
  expect(saved.can_teach.map(skill => skill.skill)).toEqual(['Architecture']);
  await expect(review).toHaveCount(0);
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

test('a member can withdraw CV processing permission from their profile', async ({ page }) => {
  await page.addInitScript(() => {
    window.fixture.consents = [{ purpose: 'ai_profile_import', accepted_at: new Date().toISOString() }];
  });
  await page.goto('/profile?tab=data');
  await page.getByTestId('withdraw-cv-consent').click();
  await expect.poll(() => page.evaluate(() => window.fixture.consents[0]?.withdrawn_at)).toEqual(expect.any(String));
  await expect(page.getByText('CV processing permission withdrawn; CV drafts and uploaded files removed.')).toBeVisible();
});

test('a member can switch AI off and delete their account', async ({ page }) => {
  await page.goto('/profile?tab=data');
  const ai = page.getByTestId('toggle-ai');
  await expect(ai).toHaveAttribute('aria-checked', 'true');
  await ai.click();
  await expect(ai).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('button', { name: /Off: your profile, CV and reflections are never sent to the AI/ }).click();
  await expect(page.getByRole('dialog')).toContainText(/never sent to the AI/);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.fixture.calls.find(call => call.method === 'put' && call.path === '/users/me')?.body)).toEqual({ ai_opt_out: true });
  // Return from Settings to check the CV controls on the profile.
  await page.locator('.profile-settings-link').click();
  await page.getByText('Experience', { exact: true }).click();
  await expect(page.getByRole('button', { name: '+ Add entry' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Update from CV' })).toHaveCount(0);

  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Data', exact: true }).click();
  await page.getByTestId('delete-account').click();
  const confirm = page.getByTestId('delete-account-confirm');
  await expect(confirm).toBeDisabled();
  await page.getByTestId('delete-account-word').fill('delete');
  await confirm.click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => window.fixture.erased)).toBe(true);
});

test('admin pages share the member pages\' cards and tabs, and show departments rather than people', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => sessionStorage.setItem('ment.fixture.auth', JSON.stringify({ id: 'admin', name: 'Org Admin', email: 'admin@example.test', role: 'admin', onboarding_complete: true, is_admin: true, admin_scope: 'org' })));
  await page.goto('/admin');
  // Sections are flat, as on member pages; the tiles inside are white cards.
  const panel = page.getByTestId('score-engagement');
  await expect(panel).toBeVisible();
  expect(await panel.evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgb(255, 255, 255)');
  expect(await page.getByTestId('admin-tab-overview').evaluate(element => getComputedStyle(element).borderRadius)).toBe('0px');
  // Programmes, never people, and nothing hidden behind "suppressed".
  // Both sections start folded, and open on request.
  await expect(page.getByTestId('field-of-study-row')).toHaveCount(0);
  await expect(page.getByTestId('skill-by-field-row')).toHaveCount(0);
  await page.getByTestId('fields-of-study-toggle').click();
  await page.getByTestId('skills-by-field-toggle').click();
  const fields = page.getByTestId('field-of-study-row');
  await expect(fields).toHaveCount(3);
  await expect(fields.first()).toContainText('MiM');
  await expect(fields.first()).toContainText('12 members');
  await expect(fields.first()).toContainText('Meetings reported');
  await expect(fields.nth(1)).toContainText('Below reporting threshold');
  await expect(fields.nth(2)).toContainText('Other programmes');
  const valuation = page.getByTestId('skill-by-field-row').first();
  await expect(valuation).toContainText('Valuation');
  await expect(valuation).toContainText('Offered by');
  await expect(valuation).toContainText('Wanted by');
  await expect(valuation.getByText('Other programmes')).toBeVisible();
  // Brand strategy has nobody wanting it or meeting on it, so those lines are left out.
  await expect(page.getByTestId('skill-by-field-row').nth(1).getByText('Wanted by')).toHaveCount(0);
  await expect(page.getByText(/Suppressed|Most active|Department|Total employees/)).toHaveCount(0);
  // One line of totals, then the scorecard in three groups.
  await expect(page.getByTestId('at-a-glance')).toHaveCount(0);
  await expect(page.getByTestId('scorecard-success')).toContainText('Is it working?');
  await expect(page.getByTestId('score-engagement')).toContainText('42%');
  await expect(page.getByTestId('score-engagement')).toContainText('27 of 64 activated alumni');
  await expect(page.getByTestId('score-acceptance')).toContainText('33%');
  await expect(page.getByTestId('score-reach')).toContainText('41 of 180 active students');
  await expect(page.getByTestId('score-connections')).toContainText('+9 in the last 30 days');
  await expect(page.getByTestId('score-crossField')).toContainText('38%');
  await expect(page.getByTestId('score-crossField')).toContainText('Linking 7 pairs of programmes');
  await expect(page.getByTestId('score-benefit')).toContainText('Of 25 answers · 80% want to continue');
  await expect(page.getByTestId('score-capacity')).toContainText('2 skills need more alumni');
  await expect(page.getByTestId('score-reply')).toContainText('19.5 h');
  // Each number says how it is counted, on request.
  const counted = page.getByTestId('score-connections').locator('details');
  await expect(counted).not.toHaveAttribute('open', '');
  await counted.locator('summary').click();
  await expect(counted).toContainText('each pair counted once');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('scorecard-export').click()]);
  expect(download.suggestedFilename()).toMatch(/^ment-scorecard-\d{4}-\d{2}-\d{2}\.csv$/);
  // The funnel shows each step against everyone invited, and where most people stop.
  const steps = page.getByTestId('funnel-step');
  await expect(steps).toHaveCount(5);
  await expect(steps.nth(3)).toContainText('70 · 22%');
  await expect(steps.nth(3).getByTestId('funnel-drop')).toBeVisible();
  // Skills to recruit alumni for, without small counts.
  await expect(page.getByTestId('recruit-row').first()).toContainText('Python');
  await expect(page.getByTestId('recruit-row').first()).toContainText('18 want it · fewer than five alumni offer it');
  // Controls left the Overview.
  await expect(page.getByText(/Match pairs|Sessions breakdown|Send reflection notes|Re-run matching/)).toHaveCount(0);
  await page.getByTestId('admin-tab-people').click();
  await expect(page.getByRole('button', { name: 'Download template' })).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});

test('the knowledge graph opens on insights and explains a skill when it is picked', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => sessionStorage.setItem('ment.fixture.auth', JSON.stringify({ id: 'admin', name: 'Org Admin', email: 'admin@example.test', role: 'admin', onboarding_complete: true, is_admin: true, admin_scope: 'org' })));
  await page.goto('/admin/graph');
  await expect(page.locator('[data-testid="knowledge-graph-canvas"] canvas')).toBeVisible();
  await expect(page.getByText('Most wanted skills')).toBeVisible();
  const gap = page.locator('.kg-ranked button').first();
  const skill = (await gap.locator('span').first().textContent()).trim();
  await gap.click();
  await expect(page.getByRole('heading', { level: 2, name: skill })).toBeVisible();
  await expect(page.getByText(/^Taught by \(\d+\)$/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Most wanted skills')).toBeVisible();
  // The skill network opens first: skills linked to each other, and the best-linked ranked.
  await expect(page.getByTestId('kg-view-skills')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('kg-ranking')).toContainText('Most connected skills');
  await expect(page.getByTestId('kg-ranking').locator('li').first()).toContainText('Public speaking');
  await page.getByTestId('kg-ranking').locator('li button').first().click();
  await expect(page.getByText('Often offered with')).toBeVisible();
  await page.keyboard.press('Escape');
  // Shared across programmes: programmes grouped by programme, and only shared skills.
  await page.getByTestId('kg-view-shared').click();
  await expect(page.getByTestId('kg-view-shared')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('kg-ranking')).toContainText('Skills shared by most programmes');
  await expect(page.getByTestId('kg-ranking').locator('li').first()).toContainText('Valuation');
  await expect(page.locator('.kg-departments')).toContainText('MSc in Finance');
  await expect(page.locator('.kg-departments li').last()).toContainText('Other programmes');
  const program = page.getByLabel('Programme', { exact: true });
  await expect(page.getByTestId('kg-filter-company')).toHaveCount(0);
  await program.selectOption('MSc in Finance');
  await expect(page.locator('.kg-departments').getByRole('button', { name: /MSc in Finance/ })).toHaveAttribute('aria-pressed', 'true');
  await program.selectOption('');
  await expect(page.locator('.kg-departments').getByRole('button', { name: /MSc in Finance/ })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Full screen' }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  await page.getByRole('button', { name: 'Exit full screen' }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
});

test('an admin sets how long data is kept, and nothing is set until they do', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => sessionStorage.setItem('ment.fixture.auth', JSON.stringify({ id: 'admin', name: 'Org Admin', email: 'admin@example.test', role: 'admin', onboarding_complete: true, is_admin: true, admin_scope: 'org' })));
  await page.goto('/admin');
  await page.getByTestId('admin-tab-settings').click();
  const conversations = page.getByTestId('retention-conversation_days');
  await expect(conversations).toHaveValue('');
  await expect(conversations).toHaveAttribute('placeholder', 'Keep');
  await conversations.fill('7');
  await page.getByTestId('save-retention').click();
  await expect(page.getByText('Each period must be a whole number of days between 30 and 3650, or empty.')).toBeVisible();
  expect(await page.evaluate(() => window.fixture.retention ?? null)).toBeNull();
  await conversations.fill('365');
  await page.getByTestId('retention-deactivated_account_days').fill('730');
  await page.getByTestId('retention-notification_days').fill('180');
  await page.getByTestId('save-retention').click();
  await expect(page.getByText('Retention periods saved')).toBeVisible();
  expect(await page.evaluate(() => window.fixture.retention)).toEqual({
    conversation_days: 365, search_days: null, reflection_days: null, audit_log_days: null, deactivated_account_days: 730,
    profile_draft_days: null, notification_days: 180, ai_telemetry_days: null, outreach_days: null,
    invitation_days: null, meeting_benefit_days: null,
  });
});

test('platform admins can create school admins for an explicit school; school admins cannot', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => sessionStorage.setItem('ment.fixture.auth', JSON.stringify({ id: 'platform', name: 'Platform Admin', email: 'platform@example.test', role: 'admin', onboarding_complete: true, is_admin: true, admin_scope: 'platform' })));
  await page.goto('/admin?tab=people');
  await page.getByTestId('add-people-toggle').click();
  const type = page.getByLabel('Account type');
  await expect(type.locator('option')).toHaveText(['Member', 'School admin']);
  await type.selectOption('admin');
  const school = page.getByLabel('School', { exact: true });
  await expect(school).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Create school admin' })).toBeDisabled();
  await school.selectOption('10000000-0000-0000-0000-000000000002');
  await page.getByLabel('Email', { exact: true }).first().fill('new-admin@example.test');
  await page.getByLabel('Full name').fill('New School Admin');
  await page.getByRole('button', { name: 'Create school admin' }).click();
  await expect(page.getByText('School admin created. No email was sent.')).toBeVisible();
  expect(await page.evaluate(() => window.fixture.adminProvisionCalls)).toEqual([{
    action: 'create_org_admin', email: 'new-admin@example.test', name: 'New School Admin',
    organization_id: '10000000-0000-0000-0000-000000000002',
  }]);

  await page.evaluate(() => sessionStorage.setItem('ment.fixture.auth', JSON.stringify({ id: 'admin', name: 'Org Admin', email: 'admin@example.test', role: 'admin', onboarding_complete: true, is_admin: true, admin_scope: 'org' })));
  await page.goto('/admin?tab=people');
  await page.getByTestId('add-people-toggle').click();
  await expect(page.getByLabel('Account type').locator('option')).toHaveText(['Member']);
});

test('an older server blocks admin creation with a useful explanation before submitting', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    sessionStorage.setItem('ment.fixture.auth', JSON.stringify({ id: 'platform', name: 'Platform Admin', email: 'platform@example.test', role: 'admin', onboarding_complete: true, is_admin: true, admin_scope: 'platform' }));
  });
  await page.goto('/admin?tab=people');
  await page.evaluate(() => { window.fixture.adminCapabilitiesUnavailable = true; });
  await page.getByTestId('add-people-toggle').click();
  await page.getByLabel('Account type').selectOption('admin');
  await expect(page.getByText('Admin account creation is not live yet.', { exact: false })).toBeVisible();
  await page.getByLabel('School', { exact: true }).selectOption('10000000-0000-0000-0000-000000000001');
  await expect(page.getByRole('button', { name: 'Create school admin' })).toBeDisabled();
  expect(await page.evaluate(() => window.fixture.adminProvisionCalls || [])).toEqual([]);
});

test('school admins see four tabs, and six KPIs folded on the Overview', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.evaluate(() => sessionStorage.setItem('ment.fixture.auth', JSON.stringify({ id: 'admin', name: 'Org Admin', email: 'admin@example.test', role: 'admin', onboarding_complete: true, is_admin: true, admin_scope: 'org' })));
  await page.goto('/admin');
  await expect(page.getByTestId('account-admin-role')).toHaveText('School admin');
  await page.getByRole('button', { name: 'Org Admin', exact: true }).click();
  await expect(page.getByRole('menu').getByText('School admin', { exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'My profile' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  const tabs = page.locator('[data-testid^="admin-tab-"]');
  await expect(tabs).toHaveText(['Overview', 'People', 'Feedback', 'Settings'], { timeout: 30_000 });
  await expect(page.getByRole('tablist')).toHaveCount(1);
  const tabStrip = page.getByRole('tablist');
  const firstPosition = await tabStrip.boundingBox();
  for (const name of ['People', 'Feedback', 'Settings', 'Overview']) {
    const selectedTab = page.getByRole('tab', { name });
    await selectedTab.click();
    await expect(selectedTab).toHaveAttribute('aria-selected', 'true');
    const panel = page.getByRole('tabpanel');
    await expect(panel).toHaveAttribute('aria-labelledby', await selectedTab.getAttribute('id'));
    const position = await tabStrip.boundingBox();
    expect(Math.abs(position.x - firstPosition.x)).toBeLessThan(1);
    expect(Math.abs(position.y - firstPosition.y)).toBeLessThan(1);
    await expect(panel).toHaveCSS('animation-name', 'none');
  }
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await tabs.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'admin-tab-people');
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('admin-tab-settings').click();
  await expect(page.getByTestId('data-retention')).toBeVisible();
  // The reflection reminder moved here; matching is the platform team's.
  await expect(page.getByRole('button', { name: 'Send reflection notes' })).toBeVisible();
  await expect(page.getByTestId('rematch-btn')).toHaveCount(0);
  // The retention field keeps its "Audit log" label; the log itself is not shown.
  await expect(page.getByText('Each event records who acted and when.', { exact: false })).toHaveCount(0);
  // The scorecard replaces the old KPI list: eight numbers, no separate KPI section.
  await page.getByTestId('admin-tab-overview').click();
  await expect(page.locator('[data-testid^="score-"]')).toHaveCount(8);
  await expect(page.getByTestId('kpis-toggle')).toHaveCount(0);
  await expect(page.getByText('Referrals')).toHaveCount(0);

  // People: every column can be searched, and filters combine.
  await page.getByTestId('admin-tab-people').click();
  await expect(page.getByTestId('users-count')).toHaveText('Showing 3 of 3');
  await page.getByTestId('filter-name').fill('viewer');
  await expect(page.getByTestId('users-count')).toHaveText('Showing 1 of 3');
  await page.getByTestId('filter-clear').click();
  await page.getByTestId('filter-role').selectOption('alumnus');
  await expect(page.getByTestId('users-count')).toHaveText('Showing 1 of 3');
  await page.getByTestId('filter-field').selectOption('Marketing');
  await expect(page.getByText('No one matches these filters.')).toBeVisible();
  await page.getByTestId('filter-clear').click();
  await page.getByTestId('filter-field').selectOption('Marketing');
  await expect(page.getByTestId('users-count')).toHaveText('Showing 1 of 3');
  await page.getByTestId('filter-clear').click();
  // The import panel comes after the list.
  const listTop = await page.getByTestId('user-filters').boundingBox();
  const importTop = await page.getByText('Import students and alumni').boundingBox();
  expect(importTop.y).toBeGreaterThan(listTop.y);

  // People: the forms to add people stay folded away until asked for.
  await page.getByTestId('admin-tab-people').click();
  await expect(page.getByTestId('add-people')).toHaveCount(0);
  await page.getByTestId('add-people-toggle').click();
  await expect(page.getByTestId('add-people')).toBeVisible();
  await expect(page.getByText('Create an account')).toBeVisible();
  await page.getByTestId('add-people-toggle').click();
  await expect(page.getByTestId('add-people')).toHaveCount(0);

  // The role is a label; changing it is a menu action with a confirmation.
  await expect(page.getByTestId('role-viewer')).toHaveText('Student');
  await expect(page.getByTestId('role-viewer').locator('button')).toHaveCount(0);
  await page.getByTestId('actions-viewer').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Change to alumnus', 'Set advisor', 'Mark invited', 'Reset password', 'Deactivate', 'Erase data']);
  await page.getByTestId('change-role-viewer').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Viewer Student will be listed as Alumnus.');
  expect(await page.evaluate(() => window.fixture.adminUserUpdates ?? [])).toEqual([]);
  await dialog.getByRole('button', { name: 'Change to Alumnus' }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.adminUserUpdates)).toEqual([{ id: 'viewer', role: 'alumnus' }]);
  await page.getByTestId('actions-peer').click();
  await expect(page.getByRole('menuitem').first()).toHaveText('Change to student');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  await expect(page.getByTestId('actions-peer')).toBeFocused();

  // Privacy: plain labels, not column names.
  await page.getByTestId('admin-tab-settings').click();
  await expect(page.getByTestId('privacy-visible')).toContainText('Field of study');
  await expect(page.getByTestId('privacy-hidden')).toContainText('Email address');
});

test('when the overview figures cannot load, the page says so instead of reporting small numbers', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => sessionStorage.setItem('ment.fixture.auth', JSON.stringify({ id: 'admin', name: 'Org Admin', email: 'admin@example.test', role: 'admin', onboarding_complete: true, is_admin: true, admin_scope: 'org' })));
  await page.goto('/admin');
  await page.evaluate(() => { window.fixture.failGet = '/admin/programme'; });
  await page.getByTestId('admin-tab-people').click();
  await page.getByTestId('admin-tab-overview').click();
  await expect(page.getByTestId('programme-unavailable')).toBeVisible();
  await expect(page.getByText(/Fewer than five|No gaps right now/)).toHaveCount(0);
  await expect(page.getByTestId('recruit')).toContainText('Not available yet.');
});

test('the search narrates what it is doing, and the student says why before a message is drafted', async ({ page }) => {
  await page.goto('/');
  const composer = page.getByRole('textbox', { name: 'Describe who could help' });
  await composer.fill('finance');
  await composer.press('Enter');
  await expect(page.getByText('Which finance skill would you like help with?')).toBeVisible();
  await page.evaluate(() => { window.fixture.holdMatches = true; });
  await composer.fill('Financial modelling');
  await composer.press('Enter');
  // While the search runs, each real stage shows as a line, the latest one still working.
  // One line at a time, phrased differently each search, changing about every
  // two seconds; once the real steps are shown, working words keep it moving.
  const progress = page.getByTestId('discovery-progress');
  await expect(progress).toHaveText(/^(Reading your request|Getting the gist|Unpacking what you need)$/);
  await expect(progress).toHaveText(/^(Searching the network|Scanning the directory|Casting a wide net)$/, { timeout: 4000 });
  await expect(progress).toHaveText(/^(Looking|Leafing|Sifting) through 12 profiles$/, { timeout: 4000 });
  await expect(progress).toHaveText('Considering Peer: teaches financial modelling', { timeout: 8000 });
  await expect(progress).toHaveText(/…$/, { timeout: 4000 });
  const first = await progress.textContent();
  await expect(progress).not.toHaveText(first, { timeout: 4000 });
  await page.evaluate(() => window.fixture.releaseMatches());
  await expect(progress).toHaveCount(0);

  // Choosing someone asks why them, before anything is written.
  await page.getByRole('button', { name: 'Choose Peer Mentor' }).click();
  const motivate = page.getByTestId('discovery-motivate');
  await expect(motivate).toContainText('Before I write to Peer: what would you like to ask, and why them?');
  const write = page.getByTestId('discovery-motivation-write');
  await expect(write).toBeDisabled();
  await page.getByTestId('discovery-motivation').fill('I am choosing between banking and venture capital.');
  await write.click();
  const draft = page.getByRole('textbox', { name: 'Suggested draft' });
  await expect(draft).toHaveValue(/I am choosing between banking and venture capital\./);
  expect(await page.evaluate(() => window.fixture.calls.find(call => call.path === '/discovery/draft').body.motivation)).toBe('I am choosing between banking and venture capital.');
  // The draft box has square corners, so its first letter is never clipped.
  expect(await draft.evaluate(element => getComputedStyle(element).borderTopLeftRadius)).toBe('0px');
});


test('a stale time response refreshes without approving a different proposal @responsive', async ({ page }) => {
  await page.addInitScript(() => {
    const { sessions, peer } = window.fixture;
    Object.assign(sessions[0], {
      status: 'scheduled',
      scheduled_at: new Date(Date.now() + 86400000).toISOString(),
      proposed_time_at: new Date(Date.now() + 2 * 86400000).toISOString(),
      proposed_time_by: peer.id,
      proposal_revision: 'first-proposal',
    });
  });
  await page.goto('/conversations?session=1');
  const step = page.getByTestId('meeting-next-step');
  const accept = step.getByRole('button', { name: /Accept.*time/i });
  await expect(accept).toBeEnabled();
  const shown = await step.innerText();
  const time = await page.evaluate(() => {
    const session = window.fixture.sessions[0];
    const confirmed = session.scheduled_at;
    session.proposed_time_at = new Date(Date.now() + 4 * 86400000).toISOString();
    session.proposal_revision = 'replacement-proposal';
    return { confirmed, replacement: session.proposed_time_at };
  });
  await accept.click();
  await expect(page.getByRole('alert')).toContainText('The proposed time changed');
  await expect.poll(() => step.innerText()).not.toBe(shown);
  expect(await page.evaluate(() => window.fixture.sessions[0].scheduled_at)).toBe(time.confirmed);
  await accept.click();
  await expect.poll(() => page.evaluate(() => window.fixture.sessions[0].scheduled_at)).toBe(time.replacement);
  await expect(accept).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.calls.filter(c => c.body?.respond_time === true).map(c => c.body.proposal_revision))).toEqual(['first-proposal', 'replacement-proposal']);
});

test('a new request keeps its actions while an earlier reflection stays on its own card @responsive', async ({ page }) => {
  await page.addInitScript(() => {
    const { user, peer } = window.fixture;
    const old = new Date(Date.now() - 86400000).toISOString();
    const now = new Date().toISOString();
    window.fixture.sessions = [
      { id: 3, status: 'completed', title: 'Earlier meeting', created_at: old, scheduled_at: old,
        mentor_id: user.id, mentee_id: peer.id, mentor: user, mentee: peer, conversation_archived: false, mentee_completed_at: old },
      { id: 4, status: 'pending', title: 'New request', created_at: now,
        mentor_id: user.id, mentee_id: peer.id, mentor: user, mentee: peer, conversation_archived: false,
        request_expires_at: new Date(Date.now() + 86400000).toISOString() },
    ];
  });
  await page.goto('/conversations?session=4');
  const earlier = page.locator('.conversation-request-card').filter({ hasText: 'Earlier meeting' });
  const current = page.locator('.conversation-request-card').filter({ hasText: 'New request' });
  await expect(earlier.getByRole('button', { name: 'Reflect now' })).toBeVisible();
  await expect(current.getByRole('button', { name: 'Decline', exact: true })).toBeVisible();
  await expect(page.getByTestId('meeting-next-step').getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0);
  await current.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.sessions[1].status)).toBe('scheduled');
  await expect(earlier.getByRole('button', { name: 'Reflect now' })).toBeVisible();
});
