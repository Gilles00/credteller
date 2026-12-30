import { defineConfig } from '@playwright/test';

// The same build as in CI, on a port of its own, so that `pnpm dev` can stay on.
const origin = 'http://localhost:3102';
// The same build as a deployment starts it: without the page that shows every component.
export const HIDDEN_ORIGIN = 'http://localhost:3103';

const API_ORIGIN = process.env.API_ORIGIN ?? 'http://127.0.0.1:8000';

// The Chrome that is already on the machine: no browser is downloaded.
export default defineConfig({
  testDir: './e2e',
  testIgnore: 'with-the-api.spec.ts', // It has a configuration of its own.
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: { baseURL: origin, channel: 'chrome' },
  projects: [
    { name: 'phone 393', use: { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true } },
    { name: 'desktop 1440', use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: [
    {
      command: 'pnpm exec next start --port 3102',
      url: origin,
      reuseExistingServer: false,
      env: { API_ORIGIN, SHOW_COMPONENTS: 'yes', MADE_UP_USERS: 'yes' },
    },
    {
      command: 'pnpm exec next start --port 3103',
      url: HIDDEN_ORIGIN,
      reuseExistingServer: false,
      env: { API_ORIGIN, SHOW_COMPONENTS: '', MADE_UP_USERS: '' },
    },
  ],
});
