import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

// Some containers ship their own Chromium and cannot download one. CI installs Playwright's.
const localChromium = '/opt/pw-browsers/chromium';

export default defineConfig({
  forbidOnly: !!process.env.CI,
  // Drawing in software takes every core, so tests side by side only slow each other down.
  workers: 1,
  use: {
    trace: 'off',
    launchOptions: existsSync(localChromium) ? { executablePath: localChromium } : {},
  },
  projects: [
    { name: 'e2e', testDir: 'tests/e2e' },
    { name: 'shots', testDir: 'tools/shots' },
  ],
});
