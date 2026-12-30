import { defineConfig } from '@playwright/test';

import app from './playwright.config.ts';

// The few tests that need the real API and its database, on port 8000. Apart from the others, because e2e/visitor.spec.ts
// puts a stand-in on that port. One app at a time (`pnpm e2e`).
export default defineConfig({
  ...app,
  testIgnore: [],
  testMatch: 'with-the-api.spec.ts',
  workers: 1, // They read their codes from one list of emails.
  webServer: [
    {
      command: 'bash ../../scripts/e2e-api.sh',
      url: 'http://127.0.0.1:8000/v1/health',
      timeout: 120_000,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    },
    ...[app.webServer ?? []].flat(),
  ],
});
