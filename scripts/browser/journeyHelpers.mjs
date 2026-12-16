import { expect } from './fixtures.mjs';

export async function waitForMotion(page) {
  await page.evaluate(async () => {
    const animations = document.getAnimations().filter(animation =>
      animation.playState === 'running' && animation.effect?.getComputedTiming().iterations !== Infinity
    );
    await Promise.all(animations.map(animation => animation.finished.catch(() => {})));
  });
}

export async function checkPhoneDetail(page, dialog) {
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

// One step from the Home chat's opening to an editable invite for Peer Mentor.
export async function draftHomeInvite(page) {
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

// In-app navigation: the fixture is rebuilt on a full page load.
export const visit = (page, path) => page.evaluate(to => { history.pushState({}, '', to); dispatchEvent(new PopStateEvent('popstate')); }, path);
