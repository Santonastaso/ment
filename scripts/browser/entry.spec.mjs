import { test, expect } from './fixtures.mjs';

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
      acceptedDraft: calls.some(call => call.path === '/users/me/onboarding' && call.body.cvDraft?.id === 1),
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
  expect(await page.evaluate(() => window.fixture.calls.some(item => item.path === '/users/me/onboarding' && item.body.cvDraft?.id === 1))).toBe(true);
  expect(await page.evaluate(() => window.fixture.consents.map(row => row.purpose))).toEqual(['ai_profile_import', 'terms_privacy']);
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
  await page.getByRole('button', { name: 'Request overview' }).click();
  await page.getByRole('dialog', { name: 'Request overview' }).getByRole('button', { name: /^Withdraw request/ }).click();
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
  await page.getByRole('button', { name: 'Review request' }).click();
  await expect(requestCard).toBeFocused();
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
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByRole('button', { name: 'Did you meet?' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Useful conversation');
  await dialog.getByRole('radio').nth(3).click();
  // The student can say whether the meeting helped; it is optional.
  await dialog.getByTestId('meeting-benefit').getByRole('button', { name: 'Yes' }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  // Meeting feedback closes cleanly. The separate weekly check-in remains optional in Profile.
  await expect(page).toHaveURL(/\/(?:conversations|c\/)/);
  await expect(page.getByRole('link', { name: 'Update profile skills' })).toHaveAttribute('href', '/profile?checkin=1');
  await expect(dialog).toBeHidden();
  await expect(page.locator('.conversation-header')).toContainText('Waiting for their reflection');
  await page.getByRole('button', { name: 'Request overview' }).click();
  await page.getByRole('button', { name: 'Edit reflection', exact: true }).click();
  await expect(dialog.getByRole('textbox')).toHaveValue('Useful conversation');
  await dialog.getByRole('textbox').fill('Updated reflection');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const saves = await page.evaluate(() => window.fixture.calls.filter(c => c.method === 'put' && c.path === '/sessions/3').map(c => c.body));
  expect(saves).toEqual([{ status: 'scheduled' }, { scheduled_at: scheduledAt }, { respond_time: true, proposal_revision: expect.any(String) }, { status: 'completed', reflection: 'Useful conversation', mentee_rating: 4, benefit: 'yes' }, { reflection: 'Updated reflection', mentee_rating: 4 }]);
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
