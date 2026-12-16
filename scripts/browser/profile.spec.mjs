import { test, expect } from './fixtures.mjs';

import { visit } from './journeyHelpers.mjs';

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
    expect(frame.border).toBe('1px solid rgb(228, 227, 227)');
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
  expect(await page.locator(':root').evaluate(element => getComputedStyle(element).getPropertyValue('--background').trim())).toBe('#fafafa');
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
  expect(await teaching.locator('h3').evaluate(element => getComputedStyle(element).color)).toBe('rgb(33, 31, 33)');
  expect(await learning.locator('h3').evaluate(element => getComputedStyle(element).color)).toBe('rgb(33, 31, 33)');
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
