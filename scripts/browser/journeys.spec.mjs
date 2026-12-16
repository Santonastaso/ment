import { test, expect } from './fixtures.mjs';

import { visit } from './journeyHelpers.mjs';

import { waitForMotion } from './journeyHelpers.mjs';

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

test('Groups heading aligns with the sidebar toggle without an empty card', async ({ page }) => {
  await page.goto('/groups');
  const heading = page.getByRole('heading', { name: 'Groups', level: 2 });
  const toggle = page.locator('.app-sidebar').getByRole('button', { name: 'Close sidebar' }).last();
  const [headingBox, toggleBox] = await Promise.all([heading.boundingBox(), toggle.boundingBox()]);
  expect(Math.abs(headingBox.y + headingBox.height / 2 - toggleBox.y - toggleBox.height / 2)).toBeLessThan(4);
  await expect(page.locator('.group-list-card')).toHaveCount(0);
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
  expect(await fill(action)).toBe('rgb(116, 35, 63)');
  expect(await fill(profile)).toBe('rgba(0, 0, 0, 0)');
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
    page.getByRole('button', { name: 'Search', exact: true }),
  ]) expect(await edge(control)).toBe('1px solid rgb(124, 119, 122)');
  // Initials sit on one of four brand tints, always in Ink, and the same
  // person keeps the same tint wherever they appear.
  const tints = ['rgb(230, 215, 220)', 'rgb(228, 222, 214)', 'rgb(218, 226, 220)', 'rgb(223, 223, 227)'];
  const ink = locator => locator.evaluate(element => getComputedStyle(element).color);
  const avatar = page.locator('.person-row [data-slot="avatar-fallback"]').first();
  expect(tints).toContain(await fill(avatar));
  expect(await ink(avatar)).toBe('rgb(33, 31, 33)');
  const own = page.locator('.app-sidebar [data-slot="avatar-fallback"]').first();
  const ownTint = await fill(own);
  expect(tints).toContain(ownTint);
  expect(await ink(own)).toBe('rgb(33, 31, 33)');
  await page.goto('/groups');
  expect(await fill(page.locator('.group-row-mark').first())).toBe('rgb(234, 233, 233)');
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
