import { test, expect } from './fixtures.mjs';

for (const [name, id, initiator, receiver] of [
  ['Francesco', '29ca4fa4-fa60-4693-b100-1910efd45f09', 'A', 'B'],
  ['Pietro', '04c047eb-aa6c-43f4-bc54-c18e84e2f88e', 'B', 'A'],
]) {
  test(`${name} can test both sides with one sign-in @responsive`, async ({ page }) => {
    await page.goto('/');
    await page.evaluate(userId => {
      window.fixture.setUser({ ...window.fixture.user, id: userId, role: 'alumni' });
      window.fixture.failNextPersonaEmail = true;
    }, id);
    const panel = page.getByRole('region', { name: 'Test as A and B' });
    const actor = role => panel.getByRole('button', { name: new RegExp(`^${name}_${role}`) });
    const button = title => panel.getByRole('button', { name: title, exact: true });
    await actor(initiator).click();
    await panel.getByLabel('Request topic').fill('Interview prep');
    await panel.getByLabel('Chat message').fill('Could we talk this week?');
    await button('Send test request').click();
    await expect(panel.getByRole('status')).toContainText('could not be confirmed');
    await panel.getByRole('button', { name: 'Retry email' }).click();
    await expect(panel.getByRole('status')).toContainText('Test email sent (1)');
    await expect(button('Accept request')).toHaveCount(0);
    await expect(actor(receiver)).toContainText('(1)');
    await actor(receiver).click();
    await button('Accept request').click();
    await panel.getByLabel('Chat message').fill('Yes, tomorrow works.');
    await button('Send message').click();
    await actor(initiator).click();
    await expect(panel.getByText('Yes, tomorrow works.')).toBeVisible();
    await panel.getByLabel('Chat message').fill('Thanks, see you then.');
    await button('Send message').click();
    const future = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    await panel.getByLabel('Proposed date and time').fill(`${future}T14:00`);
    await button('Propose time').click();
    await expect(button('Confirm time')).toHaveCount(0);
    await actor(receiver).click();
    await button('Confirm time').click();
    await expect(panel.getByRole('status')).toContainText('Test email sent (2)');
    const events = await page.evaluate(() => window.fixture.personaEmails);
    expect(events.map(({ scenario, actor }) => [scenario, actor])).toEqual([
      ['request', initiator], ['request', initiator], ['accepted', receiver],
      ['message', receiver], ['message', initiator], ['scheduled', receiver],
    ]);
    expect(events[0].deliveryId).toBe(events[1].deliveryId);
    expect(events.every(event => event.requester === initiator)).toBe(true);
    expect(JSON.stringify(events)).not.toContain('tomorrow');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(await page.evaluate(() => window.fixture.calls.filter(call => call.method !== 'get' &&
      (call.path === '/sessions' || call.path.startsWith('/sessions/'))))).toEqual([]);
  });
}

test('an ordinary member does not see the A/B tester panel @responsive', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Test as A and B' })).toHaveCount(0);
});

test('A/B restart clears only the simulated run and refresh only reloads live status @responsive', async ({ page }) => {
  const tester = '29ca4fa4-fa60-4693-b100-1910efd45f09';
  const signIn = () => page.evaluate(id => window.fixture.setUser({ ...window.fixture.user, id, role: 'alumni' }), tester);
  await page.goto('/');
  await signIn();
  await page.evaluate(() => { window.fixture.failNextPersonaEmail = true; });
  const panel = page.getByRole('region', { name: 'Test as A and B' });
  const partner = page.getByRole('region', { name: 'Live test with your partner' });
  const dialog = page.getByRole('dialog', { name: 'Start this test over?' });
  const startOver = panel.getByRole('button', { name: 'Start over', exact: true });
  const topic = panel.getByLabel('Request topic');
  const message = panel.getByLabel('Chat message');

  await panel.getByRole('button', { name: 'Francesco_B' }).click();
  await topic.fill('First test run');
  await message.fill('First simulated message');
  await panel.getByRole('button', { name: 'Send test request' }).click();
  const retry = panel.getByRole('button', { name: 'Retry email' });
  await expect(retry).toBeVisible();

  const readCount = () => page.evaluate(() => window.fixture.calls.filter(call => call.method === 'get' && call.path === '/sessions').length);
  await expect(partner.getByText('Send a request to your test partner to begin.')).toBeVisible();
  const reads = await readCount();
  await partner.getByRole('button', { name: 'Refresh status' }).click();
  await expect(partner.getByText('Partner status updated.')).toBeVisible();
  expect(await readCount()).toBeGreaterThan(reads);
  await expect(panel.getByText('First simulated message')).toBeVisible();
  await message.fill('Unsent draft');

  await startOver.click();
  await expect(dialog.getByRole('button', { name: 'Keep testing' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Keep testing' }).click();
  await expect(message).toHaveValue('Unsent draft');
  await expect(retry).toBeVisible();
  await startOver.click();
  await dialog.getByRole('button', { name: 'Start over', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(panel.getByRole('status')).toHaveText('Test reset. You can send a new request.');
  await expect(panel.getByRole('button', { name: 'Francesco_A', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('button', { name: 'Francesco_B', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(retry).toHaveCount(0);
  await expect(topic).toHaveValue('');
  await expect(message).toHaveValue('');
  await expect(panel.getByText('First simulated message')).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.personaEmails.length)).toBe(1);
  expect(await page.evaluate(() => window.fixture.calls.filter(call => call.method !== 'get' &&
    (call.path === '/sessions' || call.path.startsWith('/sessions/'))))).toEqual([]);

  await page.reload();
  await signIn();
  await expect(topic).toHaveValue('');
  await topic.fill('Second test run');
  await message.fill('Second simulated message');
  await panel.getByRole('button', { name: 'Send test request' }).click();
  await expect(panel.getByRole('status')).toHaveText('Test email sent (1).');
  await expect(panel.getByText('Second simulated message')).toBeVisible();
});
