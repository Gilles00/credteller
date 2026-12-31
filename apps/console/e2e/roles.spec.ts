// A main admin and the roles of CredTeller's staff: the list, making and changing one, and taking one away.
import { expect, test, type Page } from '@playwright/test';

import type { StaffRole, StaffRoles } from '@credteller/api-client';

import {
  ADMIN,
  FINANCE,
  SALES_REP,
  answers,
  axe,
  button,
  isPhone,
  problem,
  signInAs,
  title,
} from './made-up-answers.ts';
import { DISPUTES, MAIN_ADMIN, STAFF, SUPPORT, VERIFICATION } from './staff-answers.ts';

const HERE = '/users/roles';
const NOTHING = SALES_REP.access;
const REGIONAL: StaffRole = {
  id: '6f1e1c1e-0000-4000-8000-0000000000c1',
  name: 'Regional support',
  ready_made: null,
  is_main_admin: false,
  access: { ...NOTHING, lenders: 'change', payments: 'see' },
  rights: [],
  users: 0,
  users_off: 0,
  version: 'regional 1',
};
const ROLES: StaffRoles = { roles: STAFF.roles };
const withOwn = (own: StaffRole = REGIONAL): StaffRoles => ({ roles: [...STAFF.roles, own] });

const shown = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true });
const act = (page: Page, name: string) => button(page, name).filter({ visible: true });
const level = (page: Page, feature: string, name: string) =>
  page.getByRole('group', { name: feature, exact: true }).getByRole('radio', { name, exact: true });
const nameField = (page: Page) => page.getByLabel('Name', { exact: true });
const reason = (page: Page) => page.getByLabel('Reason (kept in the audit log)');
const fits = async (page: Page): Promise<void> => {
  expect(await axe(page)).toEqual([]);
  const size = page.viewportSize();
  if (isPhone(page)) await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (size) await page.setViewportSize(size);
};

test.beforeEach(async ({ page }) => {
  await signInAs(page, ADMIN);
  await answers(page, 'users', { json: STAFF });
});

test('a main admin goes from the users to the roles, and opens one', async ({ page }) => {
  await answers(page, 'roles', { json: ROLES });
  await page.goto('/users');
  await page.getByRole('navigation', { name: 'Users and roles' }).getByRole('link', { name: 'Roles' }).click();
  await expect(page).toHaveURL(HERE);
  await expect(page.getByRole('link', { name: 'Roles', exact: true })).toHaveAttribute('aria-current', 'page');
  if (isPhone(page)) {
    const rows = page.getByRole('list', { name: 'Roles' }).getByRole('listitem');
    await expect(rows).toHaveCount(6);
    await expect(rows.nth(0)).toHaveText('Main adminEverything, including users and roles1 user');
  } else {
    const rows = page.getByRole('table', { name: 'Roles' }).getByRole('row');
    await expect(rows).toHaveCount(7);
    await expect(rows.nth(1)).toContainText("Ready-made · can't be changed");
    for (const [at, features] of ['All', 'Changes 1, sees 2', 'Changes 3, sees 2', 'Changes 4, sees 2'].entries()) {
      await expect(rows.nth(at + 1)).toContainText(features);
    }
    await expect(rows.nth(6)).toContainText('Own lenders only');
  }
  await expect(shown(page, 'Checks new lenders and their documents')).toBeVisible();
  await expect(shown(page, 'Answers lenders and logs calls. Sees their account and payments')).toBeVisible();
  await expect(shown(page, 'There is always at least one Main admin.')).toBeVisible();
  await fits(page);
  await page
    .getByRole('link', { name: isPhone(page) ? /^Support/ : 'Open Support' })
    .filter({ visible: true })
    .click();
  await expect(title(page, 'Support')).toBeVisible();
  await expect(level(page, 'Lenders', 'Change')).toBeChecked();
  await expect(level(page, 'See a full NIN', 'No')).toBeChecked();
});

test('nobody else opens them, and nothing is asked for them', async ({ page }) => {
  for (const who of [FINANCE, SALES_REP]) {
    await signInAs(page, who);
    const asked = await answers(page, 'roles', { json: ROLES });
    for (const address of [HERE, `${HERE}/new`, `${HERE}/${SUPPORT.id}`]) {
      await page.goto(address);
      await expect(page.getByRole('heading', { name: /^You can't open Users/ })).toBeVisible();
    }
    expect(asked).toEqual([]);
  }
});

test('a role is made from another one, and is sent once also after a lost answer', async ({ page }) => {
  const keys: (string | undefined)[] = [];
  const bodies: unknown[] = [];
  await page.route('**/api/v1/staff/roles', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: ROLES });
    keys.push(route.request().headers()['idempotency-key']);
    bodies.push(route.request().postDataJSON());
    if (keys.length === 1) return route.fulfill(problem(409, 'ROLE_NAME_IN_USE'));
    return keys.length === 2 ? route.abort() : route.fulfill({ status: 201, json: { id: REGIONAL.id } });
  });
  await page.goto(HERE);
  await page.getByRole('link', { name: 'Create a role' }).filter({ visible: true }).click();
  await expect(title(page, 'Create a role')).toBeVisible();
  await act(page, 'Save role').click();
  await expect(nameField(page)).toBeFocused();
  await expect(page.getByText('Type a name, on one line.')).toBeVisible();
  expect(keys).toEqual([]);

  await nameField(page).fill('Regional support');
  const from = page.getByLabel('Start from');
  await expect(from.locator('option', { hasText: 'Main admin' })).toHaveCount(0);
  await from.selectOption('Support');
  await expect(level(page, 'What lenders say', 'Change')).toBeChecked();
  for (const feature of ['Network', 'Audit log', 'See a full NIN']) {
    await expect(page.getByRole('group', { name: feature, exact: true }).getByRole('radio')).toHaveCount(2);
  }
  await level(page, 'Flags', 'See').click();
  if (!isPhone(page)) {
    await expect(
      page.getByText(
        'Regional support can log calls with lenders and answer what lenders say. It can see verification, the network, ' +
          "disputes, flags, payments and places. It can't see consent forms, settings, commission or the audit log.",
      ),
    ).toBeVisible();
  }
  await expect(page.getByText('Users and roles stay with Main admins')).toBeVisible();
  await fits(page);
  await act(page, 'Save role').click();
  await expect(page.getByText('There is a role with this name already. Choose another name.')).toBeVisible();
  await expect(nameField(page)).toBeFocused();
  await nameField(page).fill('Regional support 2');
  await act(page, 'Save role').click();
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await act(page, 'Save role').click();
  await expect(page).toHaveURL(HERE);
  await expect(page.getByText('The role is there')).toBeVisible();
  expect(keys[1]).toBe(keys[2]);
  expect(keys[0]).not.toBe(keys[1]);
  expect(bodies[2]).toEqual({ name: 'Regional support 2', access: { ...SUPPORT.access, flags: 'see' }, rights: [] });
});

test('starting from a role takes its extra rights too', async ({ page }) => {
  await answers(page, 'roles', { json: ROLES });
  await page.goto(`${HERE}/new`);
  await page.getByLabel('Start from').selectOption(DISPUTES.name);
  await expect(level(page, 'See a full NIN', 'Yes')).toBeChecked();
  await page.getByLabel('Start from').selectOption(VERIFICATION.name);
  await expect(level(page, 'See a full NIN', 'No')).toBeChecked();
});

test('who suspends lenders has to change flags too', async ({ page }) => {
  await answers(page, 'roles', { json: ROLES });
  await page.goto(`${HERE}/${SUPPORT.id}`);
  await level(page, 'Suspend a lender', 'Yes').click();
  await act(page, 'Save role').click();
  await expect(page.getByText('Suspend a lender needs Change on Flags')).toBeInViewport();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await fits(page);
  await level(page, 'Flags', 'Change').click();
  await expect(page.getByText('Suspend a lender needs Change on Flags')).toHaveCount(0);
  await act(page, 'Save role').click();
  await expect(page.getByRole('dialog', { name: 'Change Support?' })).toBeVisible();
});

test('a change needs a reason, and is sent once after a lost answer', async ({ page }) => {
  await answers(page, 'roles', { json: ROLES });
  const keys: (string | undefined)[] = [];
  const bodies: unknown[] = [];
  await page.route(`**/api/v1/staff/roles/${SUPPORT.id}`, async (route) => {
    keys.push(route.request().headers()['idempotency-key']);
    bodies.push(route.request().postDataJSON());
    await (keys.length === 1 ? route.abort() : route.fulfill({ json: { id: SUPPORT.id } }));
  });
  await page.goto(`${HERE}/${SUPPORT.id}`);
  await level(page, 'Plans and prices', 'See').click();
  await level(page, 'Turn the network off', 'Yes').click();
  await act(page, 'Save role').click();
  const box = page.getByRole('dialog', { name: 'Change Support?' });
  await expect(box).toContainText('1 user. The change works at once.');
  await box.getByRole('button', { name: 'Save role' }).click();
  await expect(reason(page)).toBeFocused();
  expect(keys).toEqual([]);
  await reason(page).fill('Support looks up prices.');
  await fits(page);
  await box.getByRole('button', { name: 'Save role' }).click();
  await expect(box.getByRole('alert')).toBeVisible();
  await box.getByRole('button', { name: 'Save role' }).click();
  await expect(page).toHaveURL(HERE);
  await expect(page.getByText('The role is changed')).toBeVisible();
  expect(keys[0]).toBeTruthy();
  expect(keys).toEqual([keys[0], keys[0]]);
  expect(bodies[1]).toEqual({
    name: 'Support',
    access: { ...SUPPORT.access, plans: 'see' },
    rights: ['turn_network_off'],
    reason: 'Support looks up prices.',
    version: 'support 1',
  });
});

test('what another main admin changed meanwhile is not undone unseen', async ({ page }) => {
  const now: StaffRole = { ...DISPUTES, rights: [], version: 'disputes 2' };
  await answers(page, 'roles', { json: ROLES }, { json: { roles: [MAIN_ADMIN, now] } });
  const sent = await answers(page, `roles/${DISPUTES.id}`, problem(409, 'CONFLICT'));
  await page.goto(`${HERE}/${DISPUTES.id}`);
  await level(page, 'Places', 'See').click();
  await act(page, 'Save role').click();
  const box = page.getByRole('dialog');
  await reason(page).fill('More work.');
  await box.getByRole('button', { name: 'Save role' }).click();
  await expect(box.getByRole('alert')).toBeVisible();
  await expect(box.getByRole('button', { name: 'Save role' })).toBeDisabled();
  await box.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('This role was changed a moment ago')).toBeVisible();
  await fits(page);
  await act(page, 'Save role').click();
  await expect(box).toHaveCount(0);
  expect(sent).toHaveLength(1);
});

test('a sales rep does see their own commission', async ({ page }) => {
  test.skip(isPhone(page), '"In short" is only on a desktop');
  await answers(page, 'roles', { json: ROLES });
  await page.goto(`${HERE}/new`);
  await page.getByLabel('Start from').selectOption('Sales rep');
  await expect(page.getByText("It can't see consent forms, settings or the audit log.")).toBeVisible();
});

test('the role of a main admin can only be looked at', async ({ page }) => {
  await answers(page, 'roles', { json: ROLES });
  await page.goto(`${HERE}/${MAIN_ADMIN.id}`);
  await expect(title(page, 'Main admin')).toBeVisible();
  await expect(shown(page, 'Do everything in this console, and add staff or change what they can do.')).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(act(page, 'Save role')).toHaveCount(0);
  await fits(page);
});

test('the list says what a role does that a main admin made or changed', async ({ page }) => {
  const changed: StaffRole = { ...VERIFICATION, access: { ...VERIFICATION.access, places: 'no' }, users_off: 1 };
  await answers(page, 'roles', { json: { roles: [MAIN_ADMIN, changed, REGIONAL] } });
  await page.goto(HERE);
  await expect(shown(page, /^Verify lenders\. See lenders\./)).toBeVisible();
  await expect(shown(page, /^Log calls with lenders\. See payments\./)).toBeVisible();
  await expect(shown(page, /^1( user)?, 1 off$/)).toBeVisible();
  if (!isPhone(page)) await expect(page.getByText('Made by a main admin')).toBeVisible();
});

test('a role that is gone says so, and what was chosen stays after another refusal', async ({ page }) => {
  await answers(page, 'roles', { json: withOwn() }, { json: withOwn() }, { json: ROLES });
  await answers(page, `roles/${REGIONAL.id}`, problem(503, 'UNAVAILABLE'), problem(409, 'CONFLICT'));
  await page.goto(`${HERE}/${REGIONAL.id}`);
  await level(page, 'Places', 'See').click();
  await act(page, 'Save role').click();
  const box = page.getByRole('dialog');
  await reason(page).fill('More work.');
  await box.getByRole('button', { name: 'Save role' }).click();
  await expect(box.getByRole('alert')).toBeVisible();
  await expect(level(page, 'Places', 'See')).toBeChecked();
  await box.getByRole('button', { name: 'Save role' }).click();
  await expect(page.getByRole('heading', { name: "This role isn't there any more" })).toBeVisible();
  await fits(page);
  expect((await page.goto(`${HERE}/nobody`))?.status()).toBe(404);
});

test('the list that did not load', async ({ page }) => {
  await answers(page, 'roles', problem(500, 'INTERNAL'), { json: ROLES });
  await page.goto(HERE);
  await button(page, 'Try again').click();
  await expect(shown(page, 'Verification officer').first()).toBeVisible();
});

test('a role that nobody has goes, with a reason and after "Is it still you?"', async ({ page }) => {
  await answers(page, 'roles', { json: withOwn() });
  const sent = await answers(page, `roles/${REGIONAL.id}/take-away`, problem(403, 'NOT_CONFIRMED'), { status: 204 });
  await answers(page, 'confirm/start', { json: { how: 'app' } });
  await answers(page, 'confirm', { status: 204 });
  await page.goto(`${HERE}/${REGIONAL.id}`);
  await act(page, 'Take away').click();
  const box = page.getByRole('dialog', { name: 'Take away Regional support?' });
  await expect(box).toContainText("Nobody has this role. It can't be undone.");
  await reason(page).fill('Nobody needs it.');
  await fits(page);
  await box.getByRole('button', { name: 'Take away' }).click();
  const again = page.getByRole('dialog', { name: 'Is it still you?' }).getByRole('textbox');
  await again.fill('123456');
  await again.press('Enter');
  await expect(page).toHaveURL(HERE);
  await expect(page.getByText('The role is taken away')).toBeVisible();
  expect(sent).toEqual([{ reason: 'Nobody needs it.' }, { reason: 'Nobody needs it.' }]);
});

test('one that someone has stays, and a ready-made one always', async ({ page }) => {
  await answers(page, 'roles', { json: withOwn({ ...REGIONAL, users_off: 1 }) });
  await page.goto(`${HERE}/${REGIONAL.id}`);
  await expect(
    page.getByText(
      '0 users, 1 off. Give them another role first. When someone is only invited, cancel the invitation.',
    ),
  ).toBeVisible();
  await expect(act(page, 'Take away')).toHaveCount(0);
  await page.goto(`${HERE}/${SUPPORT.id}`);
  await expect(title(page, 'Support')).toBeVisible();
  await expect(page.getByText('Take this role away')).toHaveCount(0);
});
