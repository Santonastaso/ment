import { test, expect } from './fixtures.mjs';

import { checkPhoneDetail } from './journeyHelpers.mjs';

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
  await state.getByRole('button', { name: 'Change time' }).click();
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

test('Confirmation keeps the safe action focused and becomes a bottom sheet on phones @responsive', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window.fixture.sessions[0], { status: 'scheduled', scheduled_at: new Date(Date.now() - 86400000).toISOString() });
  });
  await page.goto('/conversations?session=1');
  const actions = page.getByRole('button', { name: 'Request overview' });
  await actions.click();
  const didNotMeet = page.getByRole('dialog', { name: 'Request overview' }).getByRole('button', { name: /^We didn't meet/ });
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
  await expect(dialog).toHaveCount(0);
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
