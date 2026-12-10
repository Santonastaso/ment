import { test, expect } from './fixtures.mjs';

test('Home retries the same turn without dropping a typed refinement @responsive', async ({ page }) => {
  await page.goto('/');
  const composer = page.getByRole('textbox', { name: 'Describe who could help' });
  await composer.fill('finance');
  await composer.press('Enter');
  await expect(page.getByText('Which finance skill would you like help with?')).toBeVisible();
  await page.evaluate(() => { window.fixture.failNext = '/discovery/matches'; window.fixture.holdMatches = true; });
  const query = 'Financial modelling in Zürich';
  await composer.fill(query);
  await composer.press('Enter');
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await expect(retry).toBeVisible();
  await composer.fill('An additional refinement');
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(retry).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Enter');
  await expect(retry).toBeFocused();
  await expect.poll(() => page.evaluate(() => typeof window.fixture.releaseMatches)).toBe('function');
  await page.evaluate(() => window.fixture.releaseMatches());
  await expect(page.getByText('Peer Mentor', { exact: true }).first()).toBeVisible();
  await expect(retry).toHaveCount(0);
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue('An additional refinement');
  await expect(page.locator('.discovery-user-bubble').getByText(query, { exact: true })).toHaveCount(1);
  const calls = await page.evaluate(() => window.fixture.calls.filter(call => call.path === '/discovery/matches').map(call => call.body));
  expect(calls).toHaveLength(3);
  expect(calls[1].thread_id).toBe('thread');
  expect(calls[2]).toEqual(calls[1]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('Home can recover a saved first reply that never reached the browser @responsive', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { window.fixture.loseNextMatchReplyAfterSave = true; });
  const composer = page.getByRole('textbox', { name: 'Describe who could help' });
  await composer.fill('An internship in finance');
  await composer.press('Enter');
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByText('Peer Mentor', { exact: true }).first()).toBeVisible();
  await expect(page.locator('.discovery-user-bubble')).toHaveCount(1);
  const calls = await page.evaluate(() => window.fixture.calls.filter(call => call.path === '/discovery/matches').map(call => call.body));
  expect(calls).toHaveLength(2);
  expect(calls[1]).toEqual(calls[0]);
  expect(calls[0].thread_id).toBeNull();
  expect(await page.evaluate(() => Object.keys(window.fixture.savedMatchReplies))).toEqual([calls[0].client_turn_id]);
});

test('Groups distinguishes load failure, retry, successful decisions and empty @responsive', async ({ page }) => {
  await page.addInitScript(() => {
    const expires = new Date(Date.now() + 5 * 86400000).toISOString();
    window.fixture.groups[0].pending_count = 2;
    window.fixture.unread.groupRequests = 2;
    window.fixture.groupRequests = { 1: [
      { user_id: 'mary', name: 'Mary Tester', reason: 'Help with a robotics project', expires_at: expires },
      { user_id: 'luca', name: 'Luca Tester', reason: 'Work on a case study', expires_at: expires },
    ] };
    window.fixture.failGet = '/groups/1/requests';
    window.fixture.holdLoads = ['/groups/1/requests'];
  });
  await page.goto('/groups');
  const badge = page.getByTestId('nav-groups-requests-badge');
  const row = page.locator('article.person-row').filter({ hasText: 'Test Group' });
  await row.getByRole('button', { name: /Review requests \(2\)/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Test Group' });
  const blank = dialog.getByText('No pending requests.');
  await expect(dialog.getByRole('status')).toHaveText('Loading…');
  await expect(blank).toHaveCount(0);
  await page.evaluate(() => window.fixture.pendingLoads.shift()());
  await expect(dialog.getByRole('alert')).toHaveText('Could not load join requests.');
  await expect(blank).toHaveCount(0);
  await page.evaluate(() => { window.fixture.failGet = null; });
  const retry = dialog.getByRole('button', { name: 'Try again' });
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(retry).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Enter');
  await expect(blank).toHaveCount(0);
  await page.evaluate(() => window.fixture.pendingLoads.shift()());
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect.poll(() => dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  const mary = dialog.locator('article').filter({ hasText: 'Mary Tester' });
  const luca = dialog.locator('article').filter({ hasText: 'Luca Tester' });
  await expect(mary).toBeVisible();
  await expect(luca).toBeVisible();
  await mary.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(mary).toHaveCount(0);
  await expect(luca).toBeVisible();
  // The dialog deliberately hides the background from the accessibility tree.
  await expect(row.locator('[aria-label="Test Group · Review requests (1)"]')).toHaveCount(1);
  await expect(badge).toHaveText('1');
  await luca.getByRole('button', { name: 'Decline', exact: true }).click();
  await expect(blank).toBeVisible();
  await expect(badge).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(row.getByRole('button', { name: /Review requests/ })).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.calls.filter(call => call.path === '/groups/1/requests')
    .map(({ method, body }) => [method, body?.accept]))).toEqual([['get', undefined], ['get', undefined], ['post', true], ['post', false]]);
});
