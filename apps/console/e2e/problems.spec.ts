// An error in the browser is told to the app's own address, without its words (packages/core/src/problems.ts).
import { expect, test } from '@playwright/test';

test('a mistake in the browser is told without anything private', async ({ page }) => {
  const told: string[] = [];
  await page.route('**/api/v1/problems', async (route) => {
    told.push(route.request().postData() ?? '');
    await route.fulfill({ status: 204 });
  });
  await page.goto('/');
  await page.evaluate(() => {
    const error = new RangeError('Nakato CM93022103XYZK');
    error.stack = `${String(error)}\n    at pay (${location.origin}/_next/static/chunks/a.js:1:20)`;
    window.dispatchEvent(new ErrorEvent('error', { error }));
  });
  await expect.poll(() => told).toHaveLength(1);
  expect(JSON.parse(told[0] ?? '')).toEqual({
    app: 'console',
    side: 'browser',
    kind: 'RangeError',
    places: [{ file: '.next/static/chunks/a.js', line: 1, column: 20 }],
  });
});
