// The proof of M0.11. It goes again before the merge.
import { expect, test } from '@playwright/test';

test('the app shows the health of the real API', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText(/^The API works: \w+, database ok$/)).toBeVisible();
});

test('a code that nobody knows shows words, and not a blank page', async ({ page }) => {
  await page.route('**/api/v1/health', (route) =>
    route.fulfill({ status: 400, contentType: 'application/problem+json', body: '{"code":"NEW_IN_2028"}' }),
  );
  await page.goto('/');
  await expect(page.getByRole('alert').getByText('Something went wrong on our side')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('no internet shows words too', async ({ page }) => {
  await page.route('**/api/v1/health', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByText('Check your internet.')).toBeVisible();
});
