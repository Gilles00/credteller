import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 0) < 1024;
const menu = (page: Page): Promise<string[]> => page.getByRole('navigation').getByRole('link').allInnerTexts();

// As Figma draws them: Collections 1, Users and roles 5, Network only 1 and Weekly upload 1. The accountant and the
// checker aren't drawn: they follow the table of roles.
const PEOPLE = [
  {
    who: 'owner',
    side: 'Dashboard, Collections, Defaulters, Loans, Applications, Borrowers, Check borrower, Uploads, Disputes, Reports, Settings',
    bar: 'Home, Collections, Check, Loans, More',
    more: 'Defaulters, Applications, Borrowers, Disputes, Network updates, Reports',
    tools: 'Upload loans, Check borrower',
    card: 'Your records: 94% up to date',
  },
  {
    who: 'cashier',
    side: 'Collections, Loans, Borrowers',
    bar: 'Collections, Loans, Borrowers, More',
    more: '',
    tools: '',
    card: 'Patience Atuhaire',
  },
  {
    who: 'accountant',
    side: 'Dashboard, Collections, Loans, Reports, Settings',
    bar: 'Home, Collections, Loans, More',
    more: 'Reports',
    tools: '',
    card: 'Amina Nakku',
  },
  {
    who: 'network-only',
    side: 'Dashboard, Borrowers, Loans, Check borrower, Updates, Disputes, Settings',
    bar: 'Home, Borrowers, Check, Loans, More',
    more: 'Updates, Disputes',
    tools: 'Register a borrower, Check borrower',
    card: 'Your records: 100% up to date',
  },
  {
    who: 'uploader',
    side: 'Dashboard, Borrowers, Loans, Check borrower, Uploads, Disputes, Settings',
    bar: 'Home, Borrowers, Check, Loans, More',
    more: 'Uploads, Disputes',
    tools: 'Upload loans, Check borrower',
    card: 'Upload due today',
  },
  {
    who: 'checker',
    side: 'Dashboard, Borrowers, Check borrower',
    bar: 'Home, Borrowers, Check, More',
    more: '',
    tools: 'Check borrower',
    card: 'Joan Atim',
  },
];

async function signInAs(page: Page, who: string): Promise<void> {
  await page.context().addCookies([{ name: 'made-up-user', value: who, domain: 'localhost', path: '/' }]);
}

for (const { who, side, bar, more, tools, card } of PEOPLE) {
  test(`the menus of the ${who} hold only what the role opens`, async ({ page }) => {
    await signInAs(page, who);
    await page.goto('/');
    expect((await menu(page)).join(', ')).toBe(isPhone(page) ? bar : side);
    await expect(page.locator('nav a[aria-current=page]:visible')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    if (isPhone(page)) {
      await page.getByRole('link', { name: 'More' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'More' })).toBeVisible();
      expect((await page.getByRole('main').getByRole('link').allInnerTexts()).join(', ')).toBe(more);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    } else {
      expect((await page.getByRole('banner').getByRole('link').allInnerTexts()).join(', ')).toBe(tools);
      await expect(page.getByRole('navigation').getByText(card)).toBeVisible();
    }
  });
}

test('every page of the menu opens and is marked in it', async ({ page }) => {
  await page.goto('/');
  for (const name of await menu(page)) {
    await page.getByRole('navigation').getByRole('link', { name, exact: true }).click();
    if (isPhone(page) && name === 'Check') {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check borrower');
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await page.getByRole('link', { name: 'Back' }).click();
      await expect(page).toHaveURL('/');
    } else {
      await expect(page.locator('nav a[aria-current=page]:visible')).toHaveText(name);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    }
  }
});

test('a page under More has an arrow back to it, and Borrowers keeps the bar with More marked', async ({ page }) => {
  test.skip(!isPhone(page), 'More is for a phone');
  await page.goto('/defaulters');
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page).toHaveURL('/more');
  await page.getByRole('link', { name: 'Borrowers' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Borrowers' })).toBeVisible();
  await expect(page.locator('nav a[aria-current=page]:visible')).toHaveText('More');
});

test('a page that the role doesn’t open says so, also with its address, and shows a way on', async ({ page }) => {
  await signInAs(page, 'cashier');
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: "You can't open Reports" })).toBeVisible();
  await expect(page.getByText('Your role is Cashier. Ask Brian Kato if you need it.')).toBeVisible();
  await page.getByRole('link', { name: 'Go to Collections' }).click();
  await expect(page).toHaveURL('/collections');
});

test('an address that isn’t a page isn’t found', async ({ request }) => {
  expect((await request.get('/consent-audit')).status()).toBe(404);
});

test('nothing is wider than a small phone, and every target is at least 44 px', async ({ page }) => {
  if (isPhone(page)) await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('a, button')]
      .map((element) => ({ box: element.getBoundingClientRect(), name: element.ariaLabel ?? element.textContent }))
      .filter(({ box }) => box.width > 0 && (box.width < 44 || box.height < 44))
      .map(({ name }) => name),
  );
  expect(small).toEqual([]);
});

test('no page of the console is in the files that this app sends', () => {
  // Read as text: this app never uses the console's code, not even in a test.
  const labels = (app: string): string[] =>
    [...readFileSync(path.resolve('..', app, 'app/pages.ts'), 'utf8').matchAll(/label: '([^']+)'/g)].map(
      ([, label]) => label ?? '',
    );
  const theirs = labels('console').filter((label) => !labels('lender').includes(label));
  expect(theirs).toContain('Consent audit');
  expect(theirs.length).toBeGreaterThan(8);
  const files = readdirSync('.next/static', { recursive: true, encoding: 'utf8' }).filter((name) =>
    /\.(js|css)$/.test(name),
  );
  expect(files.length).toBeGreaterThan(3);
  for (const file of files) {
    const text = readFileSync(path.join('.next/static', file), 'utf8');
    for (const label of theirs) expect(text.includes(`"${label}"`), `${label} in ${file}`).toBe(false);
  }
});
