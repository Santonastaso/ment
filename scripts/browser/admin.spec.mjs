import { test, expect } from './fixtures.mjs';

import { checkPhoneDetail } from './journeyHelpers.mjs';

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
