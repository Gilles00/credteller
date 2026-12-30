// The roles of a lender: the list, making and changing one, and taking one away.
import { expect, test, type Page } from '@playwright/test';

import type { LenderAccess, Roles } from '@credteller/api-client';

import {
  CASHIER as NOT_THE_OWNER,
  NOTHING,
  OWNER,
  USERS,
  answers,
  axe,
  button,
  isPhone,
  problem,
  signInAs,
  title,
} from './made-up-answers.ts';

type Role = Roles['roles'][number];
const role = (id: string, name: string, access: Partial<LenderAccess>, more: Partial<Role> = {}): Role => ({
  id: `6f1e1c1e-0000-4000-8000-0000000000${id}`,
  name,
  access: { ...NOTHING, ...access },
  ready_made: true,
  made_from: null,
  users: 1,
  users_off: 0,
  ...more,
});
const OFFICER = role('33', 'Loan officer', {
  collections: 'change',
  borrowers: 'change',
  applications: 'change',
  loans: 'see',
  late_loans: 'change',
  checks: 'change',
  network: 'see',
});
const CASHIER = role('31', 'Cashier', { collections: 'change', borrowers: 'see', loans: 'see' });
const TELLER = role('35', 'Teller', { collections: 'see' }, { ready_made: false, users: 0 });
/** As Figma has them (Users and roles 9). */
const ROLES: Roles = {
  features: Object.keys(NOTHING) as (keyof LenderAccess)[],
  roles: [
    role('34', 'Branch manager', {
      ...OFFICER.access,
      approve: 'change',
      loans: 'change',
      network: 'change',
      reports: 'see',
    }),
    OFFICER,
    CASHIER,
    role('32', 'Accountant', { collections: 'see', loans: 'see', reports: 'see', billing: 'change' }, { users: 0 }),
  ],
};
const withOwn = (own: Role): Roles => ({ ...ROLES, roles: [...ROLES.roles, own] });

const shown = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true });
const act = (page: Page, name: string) => button(page, name).filter({ visible: true });
const level = (page: Page, feature: string, name: string) =>
  page.getByRole('group', { name: feature }).getByRole('radio', { name, exact: true });
const nameField = (page: Page) => page.getByLabel('Name', { exact: true });

const fits = async (page: Page): Promise<void> => {
  expect(await axe(page)).toEqual([]);
  const size = page.viewportSize();
  if (isPhone(page)) await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (size) await page.setViewportSize(size);
};

test.beforeEach(async ({ page }) => {
  await signInAs(page, OWNER);
  await answers(page, 'users', { json: USERS });
});

test('the owner goes from the users to the roles, and opens one', async ({ page }) => {
  await answers(page, 'roles', { json: ROLES });
  await page.goto('/settings/users');
  await page.getByRole('navigation', { name: 'Users and roles' }).getByRole('link', { name: 'Roles' }).click();
  await expect(page).toHaveURL('/settings/roles');
  await expect(page.getByRole('link', { name: 'Roles', exact: true })).toHaveAttribute('aria-current', 'page');
  if (isPhone(page)) {
    const rows = page.getByRole('list', { name: 'Roles' }).getByRole('listitem');
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(0)).toHaveText("OwnerEverything. Can't be changed1 user");
    await expect(rows.nth(4)).toHaveText('AccountantReports, and paying CredTeller0 users');
  } else {
    const rows = page.getByRole('table', { name: 'Roles' }).getByRole('row');
    await expect(rows).toHaveCount(6);
    await expect(rows.nth(1)).toContainText("Ready-made · can't be changed");
    await expect(rows.nth(1).getByRole('link')).toHaveCount(0);
    await expect(rows.nth(2)).toContainText('9 of 11');
    await expect(rows.nth(3)).toContainText('7 of 11');
  }
  await expect(shown(page, /^A role can only use what your plan includes\. You have Loan management/)).toBeVisible();
  await fits(page);
  await page
    .getByRole('link', { name: isPhone(page) ? /^Cashier/ : 'Open Cashier' })
    .filter({ visible: true })
    .click();
  await expect(title(page, 'Cashier')).toBeVisible();
  await expect(level(page, 'Borrowers and consent forms', 'See')).toBeChecked();
  if (!isPhone(page)) await expect(shown(page, 'Ready-made role · 1 user')).toBeVisible();
});

test('nobody else opens them, and nothing is asked for them', async ({ page }) => {
  await signInAs(page, NOT_THE_OWNER);
  const asked = await answers(page, 'roles', { json: ROLES });
  for (const address of ['/settings/roles', '/settings/roles/new', `/settings/roles/${CASHIER.id}`]) {
    await page.goto(address);
    await expect(page.getByRole('heading', { name: "You can't open Users and roles" })).toBeVisible();
  }
  expect(asked).toEqual([]);
});

test('a role is made from another one, and is sent once also after a lost answer', async ({ page }) => {
  const keys: (string | undefined)[] = [];
  const bodies: unknown[] = [];
  await page.route('**/api/v1/roles', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: ROLES });
    keys.push(route.request().headers()['idempotency-key']);
    bodies.push(route.request().postDataJSON());
    if (keys.length === 1) return route.fulfill(problem(409, 'ROLE_NAME_IN_USE'));
    return keys.length === 2 ? route.abort() : route.fulfill({ status: 201, json: { id: TELLER.id } });
  });
  await page.goto('/settings/roles');
  await page.getByRole('link', { name: 'Create a role' }).filter({ visible: true }).click();
  await expect(title(page, 'Create a role')).toBeVisible();
  await act(page, 'Save role').click();
  await expect(nameField(page)).toBeFocused();
  await expect(page.getByText('Type a name, on one line.')).toBeVisible();
  expect(keys).toEqual([]);

  await nameField(page).fill('Field officer');
  await page.getByLabel('Start from').selectOption('Loan officer');
  await expect(level(page, 'Applications', 'Change')).toBeChecked();
  await expect(page.getByRole('group', { name: 'Approve and pay out' }).getByRole('radio')).toHaveCount(2);
  await expect(page.getByRole('group', { name: 'Reports' }).getByRole('radio')).toHaveCount(2);
  await level(page, 'Borrower checks', 'No').click();
  await level(page, 'Network updates and disputes', 'See').press('ArrowLeft');
  await expect(level(page, 'Network updates and disputes', 'No')).toBeChecked();
  if (!isPhone(page)) {
    await expect(
      page.getByText(
        'A field officer records repayments, registers borrowers, takes applications, follows up late loans and sees loans. ' +
          "They can't approve loans, check borrowers on the network or see reports.",
      ),
    ).toBeVisible();
  }
  await fits(page);
  await act(page, 'Save role').click();
  await expect(page.getByText('There is a role with this name already. Choose another name.')).toBeVisible();
  await expect(nameField(page)).toBeFocused();
  await nameField(page).fill('Field officer 2');
  await act(page, 'Save role').click();
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await act(page, 'Save role').click();
  await expect(page).toHaveURL('/settings/roles');
  await expect(page.getByText('The role is there')).toBeVisible();
  expect(keys[1]).toBe(keys[2]);
  expect(keys[0]).not.toBe(keys[1]);
  expect(bodies[2]).toEqual({
    name: 'Field officer 2',
    access: { ...OFFICER.access, checks: 'no', network: 'no' },
  });
});

test('only what the plan has is shown and sent', async ({ page }) => {
  await answers(page, 'roles', { json: { ...ROLES, features: ['collections', 'borrowers'] } });
  const sent = await answers(page, `roles/${CASHIER.id}`, { json: { id: TELLER.id } });
  await page.goto(`/settings/roles/${CASHIER.id}`);
  await expect(page.getByRole('main').getByRole('group')).toHaveCount(2);
  await level(page, 'Borrowers and consent forms', 'Change').click();
  await act(page, 'Save role').click();
  await expect(page.getByText('The role is changed')).toBeVisible();
  expect(sent).toEqual([{ name: 'Cashier', access: { collections: 'change', borrowers: 'change' } }]);
});

test('a change is sent once after a lost answer, and the page stays until the list is there', async ({ page }) => {
  // The ready-made one has a copy after the change, with another id.
  await answers(page, 'roles', { json: ROLES }, { json: { ...ROLES, roles: [OFFICER] } });
  const keys: (string | undefined)[] = [];
  await page.route(`**/api/v1/roles/${CASHIER.id}`, async (route) => {
    keys.push(route.request().headers()['idempotency-key']);
    await (keys.length === 1 ? route.abort() : route.fulfill({ json: { id: TELLER.id } }));
  });
  let goOn = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    goOn = resolve;
  });
  await page.goto(`/settings/roles/${CASHIER.id}`);
  await page.route(/\/settings\/roles\?_rsc/, async (route) => {
    await held;
    await route.continue();
  });
  await level(page, 'Reports', 'See').click();
  await act(page, 'Save role').click();
  await expect(page.getByRole('main').getByRole('alert')).toBeInViewport();
  await act(page, 'Save role').click();
  await expect(page.getByText('The role is changed')).toBeVisible();
  await expect(level(page, 'Reports', 'See')).toBeChecked();
  await expect(page.getByRole('heading', { name: "This role isn't there any more" })).toHaveCount(0);
  goOn();
  await expect(page).toHaveURL('/settings/roles');
  expect(keys).toHaveLength(2);
  expect(new Set(keys).size).toBe(1);
});

test('the list says what a role of their own does, and who is off', async ({ page }) => {
  const copy = role('36', 'Cashier', { collections: 'change', reports: 'see' }, { ready_made: false, users_off: 1 });
  await answers(page, 'roles', { json: { ...ROLES, roles: [{ ...copy, made_from: 'Cashier' }, TELLER] } });
  await page.goto('/settings/roles');
  await expect(shown(page, 'Records repayments and sees reports')).toBeVisible();
  await expect(shown(page, 'Sees repayments')).toBeVisible();
  await expect(shown(page, /^1( user)?, 1 off$/)).toBeVisible();
  if (!isPhone(page)) {
    await expect(page.getByText('Changed from Cashier')).toBeVisible();
    await expect(page.getByText('Made by you')).toBeVisible();
  }
});

test('a role that is gone says so, and what was chosen stays after another refusal', async ({ page }) => {
  await answers(page, 'roles', { json: ROLES }, { json: withOwn(TELLER) }, { json: { ...ROLES, roles: [OFFICER] } });
  await answers(page, `roles/${CASHIER.id}`, problem(422, 'VALIDATION_FAILED'), problem(409, 'CONFLICT'));
  await page.goto(`/settings/roles/${CASHIER.id}`);
  await level(page, 'Reports', 'See').click();
  await act(page, 'Save role').click();
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await expect(level(page, 'Reports', 'See')).toBeChecked();
  await act(page, 'Save role').click();
  await expect(page.getByRole('heading', { name: "This role isn't there any more" })).toBeVisible();
  await fits(page);
  expect((await page.goto('/settings/roles/nobody'))?.status()).toBe(404);
});

test('the list and a role that did not load', async ({ page }) => {
  await answers(page, 'roles', problem(500, 'INTERNAL'), { json: ROLES });
  await page.goto('/settings/roles');
  await button(page, 'Try again').click();
  await expect(shown(page, 'Loan officer').first()).toBeVisible();
});

test('a role of their own goes when nobody has it, after the owner shows that it is them', async ({ page }) => {
  await answers(page, 'roles', { json: withOwn(TELLER) });
  const sent = await answers(page, `roles/${TELLER.id}/take-away`, problem(403, 'NOT_CONFIRMED'), { status: 204 });
  await answers(page, 'confirm/start', { json: { how: 'password' } });
  await answers(page, 'confirm', { status: 204 });
  await page.goto(`/settings/roles/${TELLER.id}`);
  await act(page, 'Take away').click();
  const box = page.getByRole('dialog', { name: 'Take away Teller?' });
  await expect(box).toContainText("Nobody has this role. It can't be undone.");
  await fits(page);
  await box.getByRole('button', { name: 'Take away' }).click();
  const again = page.getByRole('dialog', { name: 'Is it still you?' }).getByLabel('Password');
  await again.fill('horse battery 9');
  await again.press('Enter');
  await expect(page).toHaveURL('/settings/roles');
  await expect(page.getByText('The role is taken away')).toBeVisible();
  expect(sent).toHaveLength(2);
});

test('one that someone got meanwhile stays', async ({ page }) => {
  await answers(page, 'roles', { json: withOwn(TELLER) }, { json: withOwn({ ...TELLER, users: 1 }) });
  await answers(page, `roles/${TELLER.id}/take-away`, problem(409, 'ROLE_IN_USE'));
  await page.goto(`/settings/roles/${TELLER.id}`);
  await act(page, 'Take away').click();
  const box = page.getByRole('dialog', { name: 'Take away Teller?' });
  await box.getByRole('button', { name: 'Take away' }).click();
  await expect(box.getByRole('alert')).toBeVisible();
  await expect(box).toContainText('1 user.');
  await expect(box).not.toContainText('Nobody has this role');
});

test('one that someone has stays, also when they are off', async ({ page }) => {
  await answers(page, 'roles', { json: withOwn({ ...TELLER, made_from: 'Cashier', users_off: 1 }) });
  await page.goto(`/settings/roles/${TELLER.id}`);
  await expect(page.getByText('0 users, 1 off. Give them another role first.')).toBeVisible();
  await expect(act(page, 'Take away')).toHaveCount(0);
  await page.goto(`/settings/roles/${CASHIER.id}`);
  await expect(title(page, 'Cashier')).toBeVisible();
  await expect(page.getByText('Take this role away')).toHaveCount(0);
});
