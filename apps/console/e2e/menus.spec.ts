import { expect, test, type Page } from '@playwright/test';

import { ADMIN, FINANCE, SALES_REP, answers, axe, isPhone, problem, signInAs } from './made-up-answers.ts';

// The menu comes with the answer of the API.
async function menu(page: Page): Promise<string[]> {
  const links = page.getByRole('navigation').getByRole('link');
  await expect(links.first()).toBeVisible();
  return links.allInnerTexts();
}

const FINANCE_MENU = 'Overview, Lenders, Payments, Sales reps, Places, Settings';
const SALES_MENU = 'Today, My lenders, Follow-ups, Performance, Commission';
const BOTH = { ...FINANCE, rights: SALES_REP.rights };
// As Figma draws them: Admin 1 and 36, and Sales rep 1. Staff on a phone, and someone who is both, aren't drawn.
const PEOPLE = [
  {
    who: 'a main admin',
    me: ADMIN,
    side: 'Overview, Lenders, Verification, Network, Disputes, Consent audit, Flags, Payments, Sales reps, Places, Settings, Users, Audit log',
    bar: 'Overview, Lenders, Verification, Network, More',
    more: 'Disputes, Consent audit, Flags, Payments, Sales reps, Places, Settings, Users, Audit log',
    card: 'Sarah Nambi · Main admin',
  },
  {
    who: 'a finance officer',
    me: FINANCE,
    side: FINANCE_MENU,
    bar: 'Overview, Lenders, Payments, Sales reps, More',
    more: 'Places, Settings',
    card: 'Peace Akello · Finance officer',
  },
  {
    who: 'a sales rep',
    me: SALES_REP,
    side: SALES_MENU,
    bar: 'Today, Lenders, Follow-ups, Results, Commission',
    more: null,
    card: 'Esther Nakimuli',
  },
  {
    who: 'someone who is both',
    me: BOTH,
    side: `${FINANCE_MENU}, ${SALES_MENU}`,
    bar: 'Overview, Lenders, Payments, Sales reps, More',
    more: `Places, Settings, ${SALES_MENU}`,
    card: 'Peace Akello · Finance officer',
  },
];

for (const { who, me, side, bar, more, card } of PEOPLE) {
  test(`the menus of ${who} hold only what the role opens`, async ({ page }) => {
    await signInAs(page, me);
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
  await signInAs(page, BOTH);
  await page.goto('/my-lenders');
  await expect(page.getByRole('list', { name: 'Admin', exact: true }).getByRole('link')).toHaveCount(6);
  await expect(page.getByRole('list', { name: 'Sales', exact: true }).getByRole('link')).toHaveCount(5);
});

test('a page under More has an arrow back to it', async ({ page }) => {
  test.skip(!isPhone(page), 'More is for a phone');
  await signInAs(page, ADMIN);
  await page.goto('/audit-log');
  await expect(page.getByText('This page is being built.')).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page).toHaveURL('/more');
});

test('a sales rep starts at Today and can’t open a staff page with its address', async ({ page }) => {
  await signInAs(page, SALES_REP);
  await page.goto('/');
  await expect(page).toHaveURL('/today');
  await page.goto('/payments');
  await expect(page.getByRole('heading', { name: "You can't open Payments" })).toBeVisible();
  await expect(page.getByText('Sarah Nambi')).toBeVisible(); // Who can change the role.
  await page.getByRole('link', { name: 'Go to Today' }).click();
  await expect(page).toHaveURL('/today');
});

const out = (page: Page) => page.getByRole('button', { name: 'Sign out' }).filter({ visible: true });
const STILL_IN = 'You may still be signed in';

for (const me of [ADMIN, SALES_REP]) {
  test(`signing out as ${me.role} leaves nothing behind`, async ({ page }) => {
    await signInAs(page, me);
    const asked = await answers(page, 'sign-out', { status: 204 });
    await page.goto('/');
    await menu(page);
    await page.getByRole('navigation').getByRole('link').nth(1).click();
    await expect(page.locator('nav a[aria-current=page]:visible')).not.toHaveText(/Overview|Today/);
    await page.evaluate(() => (document.documentElement.dataset.before = 'yes'));
    await out(page).dblclick();
    await expect(page).toHaveURL('/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'CredTeller staff' })).toBeVisible();
    await expect(page.locator('html[data-before]')).toHaveCount(0); // Loaded anew, so its memory is empty.
    expect(asked).toHaveLength(1);
    await page.context().clearCookies(); // As the real answer does.
    await page.goBack();
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByText(me.name)).toHaveCount(0);
    await expect(page.getByRole('navigation')).toHaveCount(0);
  });
}

test('who may still be signed in is told so, each time', async ({ page }) => {
  await signInAs(page, SALES_REP);
  const broken = problem(503, 'UNAVAILABLE');
  await answers(page, 'sign-out', broken, broken, problem(401, 'NOT_SIGNED_IN'));
  await page.goto('/today');
  await out(page).click();
  await expect(page.getByRole('main').getByText(STILL_IN)).toBeVisible();
  await expect(out(page)).toBeFocused();
  expect(await axe(page)).toEqual([]);
  // The same words again are new ones, or a screen reader says nothing.
  await page
    .getByRole('main')
    .getByRole('alert')
    .evaluate((element) => (element.dataset.before = 'yes'));
  await out(page).click();
  await expect(page.locator('[role=alert][data-before]')).toHaveCount(0);
  await expect(page.getByRole('main').getByText(STILL_IN)).toBeVisible();
  // An answer that got lost had ended the session: that is signed out too.
  await out(page).click();
  await expect(page).toHaveURL('/sign-in');
});

test('who tried too often is still told so when the wait is over', async ({ page }) => {
  await page.clock.install();
  await signInAs(page, SALES_REP);
  await answers(page, 'sign-out', { ...problem(429, 'TOO_MANY_REQUESTS'), headers: { 'Retry-After': '30' } });
  await page.goto('/today');
  await out(page).click();
  await expect(page.getByRole('main').getByText(STILL_IN)).toBeVisible();
  await page.clock.runFor(40_000);
  await expect(page.getByRole('main').getByText('Try again before you leave.')).toBeVisible();
});

test('a failure to sign out shows also on the page that was opened since', async ({ page }) => {
  await signInAs(page, SALES_REP);
  let fail = (): void => undefined;
  await page.route('**/api/v1/staff/sign-out', async (route) => {
    await new Promise<void>((resolve) => (fail = resolve));
    await route.abort();
  });
  await page.goto('/today');
  const asked = page.waitForRequest('**/api/v1/staff/sign-out');
  await out(page).click();
  await asked;
  await page.getByRole('navigation').getByRole('link', { name: 'Follow-ups' }).click();
  await expect(page).toHaveURL('/follow-ups');
  fail();
  await expect(page.getByRole('main').getByText(STILL_IN)).toBeVisible();
});

test('who can’t load who they are can still sign out', async ({ page }) => {
  await signInAs(page, ADMIN);
  await page.route('**/api/v1/staff/me', (route) => route.fulfill(problem(429, 'TOO_MANY_REQUESTS')));
  await answers(page, 'sign-out', { status: 204 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: "We couldn't load this page" })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await out(page).click();
  await expect(page).toHaveURL('/sign-in');
});
