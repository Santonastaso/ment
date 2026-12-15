import { test, expect } from './fixtures.mjs';

function luminance(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
    const c = parseInt(pair, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test('shared palette keeps text and controls legible @responsive', async ({ page }) => {
  await page.goto('/explorer');
  await expect(page.locator('.directory-results').first()).toBeVisible();
  const pairs = [
    ['card', 'ink'], ['primary', 'card'], ['graphite', 'background'],
    ...['rose', 'stone', 'sage', 'grey'].map(tint => ['ink', `avatar-${tint}`]),
    ['foreground', 'background'], ['muted-foreground', 'background'],
    ['muted-foreground', 'control-surface-hover'], ['primary', 'accent'],
    ['primary-foreground', 'primary'], ['primary-foreground', 'primary-hover'],
    ['destructive', 'card'], ['control-border', 'background', 3],
    ['control-border', 'control-surface', 3], ['ring', 'surface', 3],
    ...['attention', 'waiting', 'scheduled', 'closed', 'error'].map(
      state => [`status-${state}-fg`, `status-${state}-bg`]),
  ];
  const colors = await page.evaluate(names => {
    const style = getComputedStyle(document.documentElement);
    return Object.fromEntries(names.map(name => [name, style.getPropertyValue('--' + name).trim()]));
  }, pairs.flatMap(([fg, bg]) => [fg, bg]));
  for (const [fg, bg, minimum = 4.5] of pairs) {
    const a = luminance(colors[fg]);
    const b = luminance(colors[bg]);
    expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), fg + ' on ' + bg).toBeGreaterThanOrEqual(minimum);
  }
});
