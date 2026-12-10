import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config.mjs';

export default defineConfig({
  ...base,
  grep: /@responsive/,
  globalTimeout: 5 * 60_000,
  projects: [
    { name: 'desktop-chromium', use: { browserName: 'chromium', viewport: { width: 1280, height: 900 } } },
    { name: 'compact-chromium', use: { browserName: 'chromium', viewport: { width: 886, height: 574 } } },
    { name: 'phone-webkit', use: { ...devices['iPhone 13'], browserName: 'webkit', viewport: { width: 320, height: 700 } } },
  ],
});
