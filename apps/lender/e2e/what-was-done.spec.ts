// What was done in the business (Settings and reports 18): the words of each line, where it leads, the chips and the pages.
import { expect, test, type Page } from '@playwright/test';

import type { LenderAction, WhatWasDone } from '@credteller/api-client';

import { CASHIER, NOTHING, OWNER, axe, button, hasSession, isPhone, problem, signInAs } from './made-up-answers.ts';

const HERE = '/settings/what-was-done';
const PATIENCE = { name: 'Patience Atuhaire', opens: '6f1e1c1e-0000-4000-8000-000000000022' };
const ROLE = { name: 'Field officer', opens: '6f1e1c1e-0000-4000-8000-000000000033' };
type Line = WhatWasDone['lines'][number];

let made = 0;
const line = (action: string, more: Partial<Line> = {}): Line => {
  made += 1;
  return {
    id: `6f1e1c1e-0000-4000-8000-${String(made).padStart(12, '0')}`,
    at: '2026-12-19T13:40:00Z',
    who: 'Brian Kato',
    action: action as Line['action'],
    about: PATIENCE,
    old: {},
    new: {},
    reason: null,
    ...more,
  };
};
const MANAGER = {
  ...CASHIER,
  name: 'Grace Ainebyona',
  role: 'Branch manager',
  access: { ...NOTHING, approve: 'change' },
} as const;

/** Answers with the page that is asked for, and tells which addresses were asked. */
async function pages(page: Page, answer: (query: URLSearchParams) => WhatWasDone): Promise<string[]> {
  const asked: string[] = [];
  await page.route('**/api/v1/what-was-done*', async (route) => {
    const { search, searchParams } = new URL(route.request().url());
    asked.push(search);
    await route.fulfill({ json: answer(searchParams) });
  });
  return asked;
}
const shown = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true });
/** The rows as people see them: of the table, or of the list on a phone. */
const rows = (page: Page) =>
  isPhone(page) ? page.getByRole('list', { name: 'What was done' }).getByRole('listitem') : page.locator('tbody tr');

const fits = async (page: Page): Promise<void> => {
  expect(await axe(page)).toEqual([]);
  const size = page.viewportSize();
  if (isPhone(page)) await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (size) await page.setViewportSize(size);
};

test.beforeEach(async ({ page }) => {
  await signInAs(page, OWNER);
});

test('the owner reads who did what, and a line leads to the user or the role', async ({ page }) => {
  const lines = [
    line('user_changed', {
      old: { role: 'Cashier', branches: ['Mbarara'] },
      new: { role: 'Accountant', branches: 'all' },
    }),
    line('role_changed', { about: ROLE, old: { reports: 'no' }, new: { reports: 'see' } }),
    line('role_changed', {
      about: { name: 'Collector', opens: ROLE.opens },
      old: { name: 'Collector' },
      new: { name: 'Field officer' },
    }),
    line('user_turned_off', { reason: 'Left the business' }),
    line('user_phone_signed_out', { old: { device: null } }),
    line('user_invited_again', {
      about: { name: null, opens: null },
      old: { email: 'alan@example.com' },
      new: { email: 'allan@example.com' },
    }),
    line('user_joined', { who: 'Patience Atuhaire' }),
    line('user_invited', { new: { name: 'Patience Atuhaire', role: 'Cashier', branches: ['Mbarara'] } }),
    line('user_changed', { old: { branches: ['Mbarara'] }, new: { branch_count: 27 } }),
    line('user_phone_signed_out', { old: { device: 'Chrome on Android' } }),
  ];
  await pages(page, () => ({ lines, next: null }));
  await page.goto(HERE);
  if (!isPhone(page)) await expect(shown(page, 'Both branches. For the owner and branch managers.')).toBeVisible();
  const said = [
    ['Changed a user', 'Patience Atuhaire · role Cashier → Accountant · branch Mbarara → both branches'],
    ['Changed a role', 'Field officer · Reports: no access → can see'],
    ['Changed a role', 'Collector · now called Field officer'],
    ["Turned off a user's access", 'Patience Atuhaire · Left the business'],
    ['Signed out a phone', 'Patience Atuhaire · a phone or computer'],
    ['Sent an invitation again', 'email alan@example.com → allan@example.com'],
    ['Joined', ''],
    ['Added a user', 'Patience Atuhaire · Cashier · Mbarara'],
    ['Changed a user', 'Patience Atuhaire · branch Mbarara → 27 branches'],
    ['Signed out a phone', 'Patience Atuhaire · Chrome on Android'],
  ] as const;
  await expect(rows(page)).toHaveCount(lines.length);
  for (const [at, [what, details]] of said.entries()) {
    await expect(rows(page).nth(at)).toContainText(what);
    await expect(rows(page).nth(at)).toContainText(details);
    if (what !== 'Joined')
      await expect(rows(page).nth(at)).toContainText(isPhone(page) ? 'by Brian Kato' : 'Brian Kato');
  }
  // Who did it themselves isn't named twice.
  const joined = await rows(page).nth(6).innerText();
  expect(joined.split('Patience Atuhaire')).toHaveLength(2);
  await expect(button(page, 'Show more')).toHaveCount(0);
  await expect(rows(page).nth(5).getByRole('link')).toHaveCount(0);
  await expect(rows(page).nth(6).getByRole('link')).toHaveAttribute('href', `/settings/users/${PATIENCE.opens}`);
  await expect(rows(page).nth(1).getByRole('link')).toHaveAttribute('href', `/settings/roles/${ROLE.opens}`);
  await expect(rows(page).nth(0).getByRole('link')).toHaveAttribute('href', `/settings/users/${PATIENCE.opens}`);
  if (isPhone(page)) await expect(page.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/settings');
  else await expect(page.locator('nav[aria-label=Menu] a[aria-current=page]:visible')).toHaveText('Settings');
  await fits(page);
});

test('every kind has words of its own, and one that is new has some too', async ({ page }) => {
  const WORDS: Record<LenderAction, string> = {
    user_invited: 'Added a user',
    user_invited_again: 'Sent an invitation again',
    user_invitation_cancelled: 'Cancelled an invitation',
    user_joined: 'Joined',
    user_new_password: 'Chose a new password',
    user_changed: 'Changed a user',
    user_turned_off: "Turned off a user's access",
    user_turned_on: "Turned on a user's access",
    user_phone_signed_out: 'Signed out a phone',
    role_made: 'Made a role',
    role_changed: 'Changed a role',
    role_taken_away: 'Took a role away',
  };
  const lines = [...Object.keys(WORDS).map((action) => line(action)), line('loan_changed')];
  await pages(page, () => ({ lines, next: null }));
  await page.goto(HERE);
  await expect(rows(page)).toContainText([...Object.values(WORDS), 'Changed something']);
  await expect(page.getByText(/_/)).toHaveCount(0);
});

test('a chip asks for its lines only', async ({ page }) => {
  const asked = await pages(page, (query) => ({
    lines: query.get('only') === 'users' ? [line('user_joined')] : [line('user_turned_off')],
    next: null,
  }));
  await page.goto(HERE);
  await expect(rows(page)).toContainText(["Turned off a user's access"]);
  await page.getByRole('radio', { name: 'Users' }).check();
  await expect(rows(page)).toContainText(['Joined']);
  await page.getByRole('radio', { name: 'Cancelled or changed' }).check();
  await expect(rows(page)).toContainText(["Turned off a user's access"]);
  expect(asked).toEqual(['', '?only=users', '?only=cancelled_or_changed']);
});

test('a long list goes on where it stopped, also after an error', async ({ page }) => {
  const [first, second, third] = [line('user_joined'), line('user_turned_off'), line('role_made', { about: ROLE })];
  const asked = await pages(page, (query) => {
    if (query.get('after') === null) return { lines: [first], next: first.id };
    return query.get('after') === first.id ? { lines: [second], next: second.id } : { lines: [third], next: null };
  });
  await page.goto(HERE);
  await button(page, 'Show more').click();
  await expect(rows(page)).toHaveCount(2);
  await page.route('**/api/v1/what-was-done*', (route) => route.fulfill(problem(429, 'TOO_MANY_REQUESTS', 30)), {
    times: 1,
  });
  await button(page, 'Show more').click();
  await expect(shown(page, 'That was too soon')).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
  await fits(page);
  await button(page, 'Show more').click();
  await expect(rows(page)).toHaveCount(3);
  await expect(shown(page, 'That was too soon')).toHaveCount(0);
  await expect(page.getByText('That is everything.')).toBeFocused();
  await expect(button(page, 'Show more')).toHaveCount(0);
  expect(asked).toEqual(['', `?after=${first.id}`, `?after=${second.id}`]);
});

test('a branch manager opens it from Settings, and sees that nothing is there yet', async ({ page }) => {
  await signInAs(page, MANAGER);
  await pages(page, () => ({ lines: [], next: null }));
  await page.goto('/settings');
  await page.getByRole('main').getByRole('link', { name: 'What was done' }).click();
  await expect(page).toHaveURL(HERE);
  if (!isPhone(page)) await expect(shown(page, 'Mbarara. For the owner and branch managers.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nothing yet' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Users' })).toHaveCount(0);
  await fits(page);
});

test('nobody else opens it, and nothing is asked for them', async ({ page }) => {
  await signInAs(page, { ...CASHIER, access: { ...CASHIER.access, approve: 'see' } });
  const asked = await pages(page, () => ({ lines: [], next: null }));
  await page.goto(HERE);
  await expect(page.getByRole('heading', { name: "You can't open What was done" })).toBeVisible();
  expect(asked).toEqual([]);
});

test('a list that did not load can be tried again, and who is signed out goes to sign in', async ({ page }) => {
  await pages(page, () => ({ lines: [line('user_joined')], next: null }));
  await page.route('**/api/v1/what-was-done*', (route) => route.fulfill(problem(403, 'NOT_ALLOWED')), { times: 1 });
  await page.goto(HERE);
  await button(page, 'Try again').click();
  await expect(rows(page)).toHaveCount(1);
  await hasSession(page);
  await page.route('**/api/v1/what-was-done*', (route) => route.fulfill(problem(401, 'NOT_SIGNED_IN')));
  await page.getByRole('radio', { name: 'Users' }).click(); // Not check(): the page is gone before it is checked.
  await expect(page).toHaveURL(/\/sign-in/);
});
