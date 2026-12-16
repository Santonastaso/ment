import { test, expect } from './fixtures.mjs';

import { draftHomeInvite } from './journeyHelpers.mjs';

test('the public site has one canonical home URL', async ({ page }) => {
  await page.goto('/welcome');
  await page.evaluate(() => { window.fixture.persistAuth = true; window.fixture.setUser(null); });
  await page.goto('/welcome');
  await expect(page).toHaveURL(new URL('/', page.url()).href);
  await expect(page.getByRole('heading', { name: 'Can we practise a case interview?' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Sign in' }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('textbox', { name: 'Email' })).toBeVisible();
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
