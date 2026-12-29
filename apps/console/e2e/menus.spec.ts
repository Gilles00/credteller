import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { HIDDEN_ORIGIN } from '../playwright.config.ts';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 0) < 1024;
// Next puts the title of a page there a moment after its content, so this waits for it. A page without one fails.
const axe = async (page: Page): Promise<unknown> => {
  await expect(page).toHaveTitle(/CredTeller/);
  return (await new AxeBuilder({ page }).analyze()).violations;
};
const menu = (page: Page): Promise<string[]> => page.getByRole('navigation').getByRole('link').allInnerTexts();

const FINANCE = 'Overview, Lenders, Payments, Sales reps, Places, Settings';
const SALES = 'Today, My lenders, Follow-ups, Performance, Commission';
// As Figma draws them: Admin 1 and 36, and Sales rep 1. Staff on a phone, and someone who is both, aren't drawn.
const PEOPLE = [
  {
    who: 'admin',
    side: 'Overview, Lenders, Verification, Network, Disputes, Consent audit, Flags, Payments, Sales reps, Places, Settings, Users, Audit log',
    bar: 'Overview, Lenders, Verification, Network, More',
    more: 'Disputes, Consent audit, Flags, Payments, Sales reps, Places, Settings, Users, Audit log',
    card: 'Sarah Nambi · Admin',
  },
  {
    who: 'finance',
    side: FINANCE,
    bar: 'Overview, Lenders, Payments, Sales reps, More',
    more: 'Places, Settings',
    card: 'Peace Akello · Finance officer',
  },
  {
    who: 'sales-rep',
    side: SALES,
    bar: 'Today, Lenders, Follow-ups, Results, Commission',
    more: null,
    card: 'Kampala, Masaka, Kyotera',
  },
  {
    who: 'both',
    side: `${FINANCE}, ${SALES}`,
    bar: 'Overview, Lenders, Payments, Sales reps, More',
    more: `Places, Settings, ${SALES}`,
    card: 'Peace Akello · Finance officer',
  },
];

async function signInAs(page: Page, who: string): Promise<void> {
  await page.context().addCookies([{ name: 'made-up-user', value: who, domain: 'localhost', path: '/' }]);
}

for (const { who, side, bar, more, card } of PEOPLE) {
  test(`the menus of "${who}" hold only what the role opens`, async ({ page }) => {
    await signInAs(page, who);
    await page.goto('/');
    expect((await menu(page)).join(', ')).toBe(isPhone(page) ? bar : side);
    await expect(page.locator('nav a[aria-current=page]:visible')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    expect(await axe(page)).toEqual([]);
    if (!isPhone(page)) await expect(page.getByRole('navigation').getByText(card)).toBeVisible();
    else if (more) {
      await page.getByRole('link', { name: 'More' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'More' })).toBeVisible();
      expect((await page.getByRole('main').getByRole('link').allInnerTexts()).join(', ')).toBe(more);
      expect(await axe(page)).toEqual([]);
    }
  });
}

test('someone who is both has a sidebar with two groups', async ({ page }) => {
  test.skip(isPhone(page), 'the sidebar is for a desktop');
  await signInAs(page, 'both');
  await page.goto('/my-lenders');
  await expect(page.getByRole('list', { name: 'Admin', exact: true }).getByRole('link')).toHaveCount(6);
  await expect(page.getByRole('list', { name: 'Sales', exact: true }).getByRole('link')).toHaveCount(5);
});

test('a page under More has an arrow back to it', async ({ page }) => {
  test.skip(!isPhone(page), 'More is for a phone');
  await page.goto('/audit-log');
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page).toHaveURL('/more');
});

test('a sales rep starts at Today and can’t open a staff page with its address', async ({ page }) => {
  await signInAs(page, 'sales-rep');
  await page.goto('/');
  await expect(page).toHaveURL('/today');
  await page.goto('/payments');
  await expect(page.getByRole('heading', { name: "You can't open Payments" })).toBeVisible();
  await page.getByRole('link', { name: 'Go to Today' }).click();
  await expect(page).toHaveURL('/today');
});

test('nobody chooses who they are where the server doesn’t allow it', async ({ page }) => {
  await signInAs(page, 'sales-rep');
  await page.goto(`${HIDDEN_ORIGIN}/`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
});
