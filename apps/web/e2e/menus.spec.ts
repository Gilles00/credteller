import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 0) < 1024;

test('the header leads to the pages that Figma draws in it', async ({ page }) => {
  await page.goto('/borrowers');
  const header = page.getByRole('navigation').getByRole('link');
  const names = await header.evaluateAll((links) =>
    links
      .filter((link) => link.checkVisibility())
      .map((link) => link.ariaLabel ?? (link as HTMLElement).innerText.replace(/^C\n/, '')),
  );
  expect(names.join(', ')).toBe(
    isPhone(page) ? 'CredTeller, For borrowers, Sign in' : 'CredTeller, For lenders, For borrowers, Help, Sign in',
  );
  await expect(page.locator('nav a[aria-current=page]:visible')).toHaveCount(1);
});

test('every link of the header and the footer opens a page that everyone can use', async ({ page }) => {
  await page.goto('/');
  const links = await page
    .locator('header a, footer a')
    .evaluateAll((all) => [...new Set(all.map((link) => link.getAttribute('href') ?? ''))]);
  expect(links.toSorted()).toEqual(['/', '/borrowers', '/consent', '/help', '/privacy', '/sign-in', '/terms']);
  for (const link of links) {
    expect((await page.goto(link))?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});
