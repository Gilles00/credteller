import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import type { Me } from '../app/me.ts';
import { menusFor } from '../app/pages.ts';
import { ACCOUNTANT, CASHIER, NOTHING, OWNER, signInAs } from './made-up-answers.ts';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 0) < 1024;
// Next puts the title of a page there a moment after its content, so this waits for it. A page without one fails.
const axe = async (page: Page): Promise<unknown> => {
  await expect(page).toHaveTitle(/CredTeller/);
  return (await new AxeBuilder({ page }).analyze()).violations;
};
const menu = (page: Page): Promise<string[]> => page.getByRole('navigation').getByRole('link').allInnerTexts();

// As Figma draws them: Collections 1 and Users and roles 5. The accountant isn't drawn, and follows the table of roles.
const PEOPLE = [
  {
    me: OWNER,
    side: 'Dashboard, Collections, Defaulters, Loans, Applications, Borrowers, Check borrower, Uploads, Disputes, Reports, Settings',
    bar: 'Home, Collections, Check, Loans, More',
    more: 'Defaulters, Applications, Borrowers, Disputes, Network updates, Reports, Users and roles, Settings',
    tools: 'Upload loans, Check borrower',
    card: 'Owner · Mbarara, Ishaka',
  },
  {
    me: CASHIER,
    side: 'Collections, Loans, Borrowers',
    bar: 'Collections, Loans, Borrowers, More',
    more: '',
    tools: '',
    card: 'Cashier · Mbarara',
  },
  {
    me: ACCOUNTANT,
    side: 'Dashboard, Collections, Loans, Reports, Settings',
    bar: 'Home, Collections, Loans, More',
    more: 'Reports, Settings',
    tools: '',
    card: 'Accountant · Mbarara, Ishaka',
  },
];

test.beforeEach(async ({ page }) => {
  await signInAs(page, OWNER);
});

for (const { me, side, bar, more, tools, card } of PEOPLE) {
  test(`the menus of the ${me.role} hold only what the role opens`, async ({ page }) => {
    await signInAs(page, me);
    await page.goto('/');
    await expect(page.locator('nav a[aria-current=page]:visible')).toHaveCount(1);
    expect((await menu(page)).join(', ')).toBe(isPhone(page) ? bar : side);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    expect(await axe(page)).toEqual([]);
    if (isPhone(page)) {
      await page.getByRole('link', { name: 'More' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'More' })).toBeVisible();
      await expect(page.getByRole('main').getByText(me.business)).toBeVisible();
      expect((await page.getByRole('main').getByRole('link').allInnerTexts()).join(', ')).toBe(more);
      expect(await axe(page)).toEqual([]);
    } else {
      expect((await page.getByRole('banner').getByRole('link').allInnerTexts()).join(', ')).toBe(tools);
      await expect(page.getByRole('navigation').getByText(me.name)).toBeVisible();
      await expect(page.getByRole('navigation').getByText(card)).toBeVisible();
      await expect(page.getByRole('navigation').getByText(me.business)).toBeVisible();
    }
  });
}

test('who has no dashboard begins at the first page of their menu', async ({ page }) => {
  await signInAs(page, CASHIER);
  await page.goto('/');
  await expect(page).toHaveURL('/collections');
  await expect(page.getByRole('heading', { level: 1, name: 'Collections' })).toBeVisible();
});

// Network only 1 and Weekly upload 1. No page shows them until the API says which plan a lender has (M2.3).
test('the menus of Network only hold what that plan has', () => {
  const owner = {
    ...NOTHING,
    users: 'change',
    borrowers: 'change',
    checks: 'change',
    network: 'change',
    billing: 'change',
  } as const;
  const checker = { ...NOTHING, users: 'no', borrowers: 'see', checks: 'change' } as const;
  const menus = (access: Me['access'], updates: 'typed' | 'file'): string[] => {
    const { side, bar, more } = menusFor({ ...OWNER, access, plan: 'network-only', updates });
    return [side, bar, more].map((ids) => ids.join(' '));
  };
  const [bar, rest] = ['home borrowers check loans more', 'disputes settings'];
  const more = 'disputes users settings';
  expect(menus(owner, 'typed')).toEqual([`home borrowers loans check updates ${rest}`, bar, `updates ${more}`]);
  expect(menus(owner, 'file')).toEqual([`home borrowers loans check uploads ${rest}`, bar, `uploads ${more}`]);
  expect(menus(checker, 'typed')).toEqual(['home borrowers check', 'home borrowers check more', '']);
});

test('every page of the menu opens and is marked in it', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('nav a[aria-current=page]:visible')).toHaveCount(1);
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
  await signInAs(page, CASHIER);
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
  if (isPhone(page)) await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  await expect(page.locator('nav a[aria-current=page]:visible')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('a, button')]
      .map((element) => ({ box: element.getBoundingClientRect(), name: element.ariaLabel ?? element.textContent }))
      .filter(({ box }) => box.width > 0 && (box.width < 44 || box.height < 44))
      .map(({ name }) => name),
  );
  expect(small).toEqual([]);
});

// Read as text: this app never uses the console's code, not even in a test.
const listed = (app: string, key: 'label' | 'href'): string[] =>
  [...readFileSync(path.resolve('..', app, 'app/pages.ts'), 'utf8').matchAll(new RegExp(`${key}: '([^']+)'`, 'g'))].map(
    ([, value]) => value ?? '',
  );
// A tab of this app has the name of a page there (Users and roles 9). The address of that page is still looked for.
const ALSO_HERE = ['Users'];
const onlyConsole = (key: 'label' | 'href'): string[] =>
  listed('console', key).filter((value) => !listed('lender', key).includes(value) && !ALSO_HERE.includes(value));

test('no page of the console is in the scripts that this app sends', () => {
  const labels = onlyConsole('label');
  expect(labels).toContain('Consent audit');
  const files = readdirSync('.next/static', { recursive: true, encoding: 'utf8' }).filter((name) =>
    name.endsWith('.js'),
  );
  const all = files.map((name) => readFileSync(path.join('.next/static', name), 'utf8')).join('\n');
  // Words of a component that does go to the phone: proof that this looks in the right place.
  expect(all).toContain("You can't open");
  for (const label of labels) expect(all.includes(`"${label}"`), label).toBe(false);
});

test('no page of the console is in the pages that this app sends', async ({ page }) => {
  const [labels, addresses] = [onlyConsole('label'), onlyConsole('href')];
  expect(addresses).toContain('/consent-audit');
  for (const { me } of PEOPLE) {
    await signInAs(page, me);
    // The owner opens every page. What the others see is less of the same.
    for (const address of me === OWNER ? listed('lender', 'href') : ['/']) {
      await page.goto(address);
      await expect(page.getByText(me.name).first()).toBeAttached();
      const html = await page.content();
      for (const label of labels) expect(html.includes(`>${label}<`), `${label} in ${address}`).toBe(false);
      for (const other of addresses) expect(html.includes(`href="${other}"`), `${other} in ${address}`).toBe(false);
    }
  }
});

test('Settings leads to Network updates, which the sidebar doesn’t have', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('main').getByRole('link', { name: 'Network updates' }).click();
  await expect(page).toHaveURL('/network-updates');
  if (!isPhone(page)) await expect(page.locator('nav a[aria-current=page]:visible')).toHaveText('Settings');
});
