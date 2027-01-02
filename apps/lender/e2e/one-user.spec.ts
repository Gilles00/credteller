// The page of one user: what they can do, another role or branch, turning access off, and signing out one phone.
import { expect, test, type Page } from '@playwright/test';

import type { OneUser } from '@credteller/api-client';

import {
  CASHIER,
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

const MOSES: OneUser = {
  id: '6f1e1c1e-0000-4000-8000-000000000027',
  name: 'Moses Tugume',
  email: 'moses@example.com',
  phone: '0701 ••• 772',
  role: 'Loan officer',
  role_id: '6f1e1c1e-0000-4000-8000-000000000033',
  access: { ...NOTHING, collections: 'change', borrowers: 'change', loans: 'see', checks: 'change' },
  branches: ['Mbarara'],
  branch_ids: ['6f1e1c1e-0000-4000-8000-000000000011'],
  status: 'active',
  added_at: '2026-11-16T08:00:00Z',
  last_sign_in_at: '2026-12-19T13:40:00Z',
  phones: [
    { id: '6f1e1c1e-0000-4000-8000-000000000041', device: 'Chrome on Android', last_used_at: '2026-12-19T13:40:00Z' },
    { id: '6f1e1c1e-0000-4000-8000-000000000042', device: null, last_used_at: '2026-12-18T06:00:00Z' },
  ],
  latest: [
    { action: 'user_phone_signed_out', at: '2026-12-01T09:00:00Z' },
    { action: 'user_joined', at: '2026-11-16T09:00:00Z' },
  ],
};
const HERE = `/settings/users/${MOSES.id}`;
const ONE = `users/${MOSES.id}`;
const LIST = {
  ...USERS,
  users: [
    ...USERS.users,
    { ...USERS.users[1], id: MOSES.id, name: MOSES.name, role: MOSES.role } as (typeof USERS.users)[number],
  ],
};
const shown = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true });
const act = (page: Page, name: string) => button(page, name).filter({ visible: true });
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });

const fits = async (page: Page): Promise<void> => {
  expect(await axe(page)).toEqual([]);
  const size = page.viewportSize();
  if (isPhone(page)) await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (size) await page.setViewportSize(size);
};

test.beforeEach(async ({ page }) => {
  await signInAs(page, OWNER);
  await answers(page, 'users', { json: LIST });
});

test('the owner opens a user from the list, and sees what they can do', async ({ page }) => {
  await answers(page, ONE, { json: MOSES });
  await page.goto('/settings/users');
  await page
    .getByRole('link', { name: isPhone(page) ? /Moses Tugume/ : 'Open Moses Tugume' })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL(HERE);
  await expect(title(page, 'Moses Tugume')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What Moses can do' })).toBeVisible();
  const can = page.getByRole('main').locator('section dl > div');
  await expect(can).toHaveCount(11);
  await expect(can.filter({ hasText: 'Collections and receipts' })).toContainText('Can change');
  await expect(can.filter({ hasText: 'Loans, interest and schedules' })).toContainText('Can see');
  await expect(can.filter({ hasText: 'Borrower checks' })).toContainText('Yes');
  await expect(can.filter({ hasText: 'Reports' })).toContainText('No access');
  await expect(shown(page, '0701 ••• 772')).toBeVisible();
  await expect(shown(page, 'A phone or computer')).toBeVisible();
  if (isPhone(page)) await expect(page.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/settings/users');
  else {
    await expect(shown(page, 'Loan officer at Mbarara · added Mon 16 Nov 2026 by Brian Kato')).toBeVisible();
    await expect(shown(page, 'Joined')).toBeVisible();
    await expect(shown(page, 'Signed out a phone')).toBeVisible();
  }
  await fits(page);
});

test('nobody else opens it, and nothing is asked for them', async ({ page }) => {
  await signInAs(page, CASHIER);
  const asked = await answers(page, ONE, { json: MOSES });
  await page.goto(HERE);
  await expect(page.getByRole('heading', { name: "You can't open Users and roles" })).toBeVisible();
  await expect(shown(page, 'Moses')).toHaveCount(0);
  expect(asked).toEqual([]);
});

test('a user that is not there, and one that did not load', async ({ page }) => {
  await answers(page, ONE, problem(404, 'NOT_FOUND'), { json: MOSES });
  await page.goto(HERE);
  await expect(act(page, 'Turn off access')).toHaveCount(0);
  await fits(page);
  await button(page, 'Try again').click();
  await expect(title(page, 'Moses Tugume')).toBeVisible();
  expect((await page.goto('/settings/users/nobody'))?.status()).toBe(404);
});

test('another role says what changes, and is sent once also after a lost answer', async ({ page }) => {
  await answers(page, ONE, { json: MOSES });
  const keys: (string | undefined)[] = [];
  const bodies: unknown[] = [];
  await page.route(`**/api/v1/${ONE}/role`, async (route) => {
    keys.push(route.request().headers()['idempotency-key']);
    bodies.push(route.request().postDataJSON());
    await (keys.length === 1 ? route.abort() : route.fulfill({ status: 204 }));
  });
  await page.goto(HERE);
  await act(page, 'Change role or branch').click();
  const box = dialog(page, "Change Moses's role");
  await expect(box.getByText('Now: Loan officer at Mbarara.')).toBeVisible();
  await expect(box.getByLabel('New role')).toHaveValue(MOSES.role_id);
  await expect(box.getByText('Nothing yet. Choose another role or branch.')).toBeVisible();
  await box.getByLabel('New role').selectOption('Accountant');
  await expect(box.getByRole('status')).toContainText(
    'Moses can also pay CredTeller and see reports. Moses can no longer record repayments and give receipts, ' +
      'add and change borrowers and check borrowers.',
  );
  await expect(box.getByRole('status')).not.toContainText('from now on');
  await box.getByLabel('Branch').selectOption('Ishaka');
  await expect(box.getByRole('status')).toContainText('Moses works at Ishaka from now on. Until now it was Mbarara.');
  await fits(page);
  await box.getByRole('button', { name: 'Change role' }).click();
  await expect(box.getByRole('alert')).toBeVisible();
  await box.getByRole('button', { name: 'Change role' }).click();
  await expect(page).toHaveURL('/settings/users');
  await expect(page.getByText("Moses's role is changed")).toBeVisible();
  expect(new Set(keys).size).toBe(1);
  expect(bodies[1]).toEqual({
    role: '6f1e1c1e-0000-4000-8000-000000000032',
    branches: ['6f1e1c1e-0000-4000-8000-000000000012'],
  });
});

test('access is turned off after the owner shows that it is them', async ({ page }) => {
  await answers(page, ONE, { json: MOSES });
  const sent = await answers(page, `${ONE}/turn-off`, problem(403, 'NOT_CONFIRMED'), { status: 204 });
  await answers(page, 'confirm/start', { json: { how: 'password' } });
  await answers(page, 'confirm', { status: 204 });
  await page.goto(HERE);
  await act(page, 'Turn off access').click();
  const box = dialog(page, "Turn off Moses's access?");
  await expect(box).toContainText('It frees one of your 6 users.');
  await expect(box).toContainText('You can turn it on again later.');
  await expect(box).toContainText('keep the name Moses Tugume');
  await fits(page);
  await box.getByRole('button', { name: 'Turn off access' }).click();
  await dialog(page, 'Is it still you?').getByLabel('Password').fill('horse battery 9');
  await dialog(page, 'Is it still you?').getByLabel('Password').press('Enter');
  await expect(page).toHaveURL('/settings/users');
  await expect(page.getByText("Moses's access is off")).toBeVisible();
  expect(sent).toHaveLength(2);
});

test('one phone is signed out, and the other stays', async ({ page }) => {
  await answers(page, ONE, { json: MOSES }, { json: { ...MOSES, phones: MOSES.phones.slice(1) } });
  const sent = await answers(page, `${ONE}/phones/${MOSES.phones[0]?.id ?? ''}/sign-out`, { status: 204 });
  await page.goto(HERE);
  await page.getByRole('button', { name: /^Sign out Chrome on Android/ }).click();
  const box = dialog(page, 'Sign out Moses there?');
  await fits(page);
  await box.getByRole('button', { name: 'Sign out' }).click();
  await expect(box).toHaveCount(0);
  await expect(page.getByText('Moses is signed out there')).toBeVisible();
  await expect(shown(page, 'Chrome on Android')).toHaveCount(0);
  await expect(shown(page, 'A phone or computer')).toBeVisible();
  expect(sent).toHaveLength(1);
});

test('whose access is off can only be turned on, and has what they had', async ({ page }) => {
  const off: OneUser = { ...MOSES, status: 'off', phones: [], latest: [] };
  await answers(page, ONE, { json: off }, { json: off }, { json: { ...off, status: 'active' } });
  const sent = await answers(page, `${ONE}/turn-on`, problem(409, 'NO_USERS_LEFT'), { status: 204 });
  await page.goto(HERE);
  await expect(page.getByRole('heading', { name: 'What Moses could do' })).toBeVisible();
  await act(page, 'Change role or branch').click();
  await expect(dialog(page, "Change Moses's role")).toContainText("Moses's access stays off.");
  await fits(page);
  await dialog(page, "Change Moses's role").getByRole('button', { name: 'Cancel' }).click();
  await expect(act(page, 'Turn off access')).toHaveCount(0);
  await fits(page);
  await act(page, 'Turn on access').click();
  const box = dialog(page, "Turn on Moses's access?");
  await expect(box).toContainText('with a code by email, as Loan officer at Mbarara.');
  await fits(page);
  await box.getByRole('button', { name: 'Turn on access' }).click();
  await expect(box.getByRole('alert')).toContainText('Make room for one more first.');
  await box.getByRole('button', { name: 'Turn on access' }).click();
  await expect(box).toHaveCount(0);
  await expect(page.getByText("Moses's access is on")).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What Moses can do' })).toBeVisible();
  await expect(act(page, 'Turn off access')).toBeVisible();
  expect(sent).toHaveLength(2);
});

const CASHIER_ROLE = USERS.roles[0] ?? { id: '', name: '', access: NOTHING };
const AS_CASHIER: OneUser = { ...MOSES, role: 'Cashier', role_id: CASHIER_ROLE.id, access: CASHIER_ROLE.access };

test('a page that is opened again never begins with the role of before', async ({ page }) => {
  let now = MOSES;
  let release = (): void => undefined;
  let wait = Promise.resolve();
  await page.route(`**/api/v1/${ONE}`, async (route) => {
    await wait;
    await route.fulfill({ json: now });
  });
  const sent = await answers(page, `${ONE}/role`, { status: 204 });
  await page.goto(HERE);
  await act(page, 'Change role or branch').click();
  await page.getByLabel('New role').selectOption('Cashier');
  await button(page, 'Change role').click();
  await expect(page).toHaveURL('/settings/users');
  now = AS_CASHIER;
  wait = new Promise((resolve) => {
    release = resolve;
  });
  await page
    .getByRole('link', { name: isPhone(page) ? /Moses Tugume/ : 'Open Moses Tugume' })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL(HERE);
  await expect(page.getByRole('heading', { name: '4 of 6 users' })).toHaveCount(0);
  await expect(act(page, 'Change role or branch')).toHaveCount(0);
  await expect(shown(page, 'moses@example.com')).toHaveCount(0);
  release();
  await act(page, 'Change role or branch').click();
  await page.getByLabel('Branch').selectOption('Ishaka');
  await button(page, 'Change role').click();
  await expect(page).toHaveURL('/settings/users');
  expect(sent[1]).toEqual({ role: CASHIER_ROLE.id, branches: ['6f1e1c1e-0000-4000-8000-000000000012'] });
});

test('after a lost answer the old role is sent again, and not taken for no change', async ({ page }) => {
  // The page can't be read anew either, so it goes on saying Cashier.
  await answers(page, ONE, { json: AS_CASHIER }, problem(503, 'UNAVAILABLE'));
  const bodies: unknown[] = [];
  await page.route(`**/api/v1/${ONE}/role`, async (route) => {
    bodies.push(route.request().postDataJSON());
    await (bodies.length === 1 ? route.abort() : route.fulfill({ status: 204 }));
  });
  await page.goto(HERE);
  await act(page, 'Change role or branch').click();
  const box = dialog(page, "Change Moses's role");
  await box.getByLabel('New role').selectOption('Accountant');
  await box.getByRole('button', { name: 'Change role' }).click();
  await expect(box.getByRole('alert')).toBeVisible();
  await box.getByLabel('New role').selectOption('Cashier');
  await box.getByRole('button', { name: 'Change role' }).click();
  await expect(page).toHaveURL('/settings/users');
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toMatchObject({ role: CASHIER_ROLE.id });
});

for (const [what, reply] of [
  ['a lost answer', undefined],
  ['someone else who was first', problem(409, 'CONFLICT')],
] as const) {
  test(`after ${what} the page says how it is now`, async ({ page }) => {
    await answers(page, ONE, { json: MOSES }, { json: { ...MOSES, status: 'off', phones: [] } });
    await page.route(`**/api/v1/${ONE}/turn-off`, (route) => (reply ? route.fulfill(reply) : route.abort()));
    await page.goto(HERE);
    await act(page, 'Turn off access').click();
    const box = page.getByRole('dialog');
    await box.getByRole('button', { name: 'Turn off access' }).click();
    await expect(box.getByRole('alert')).toBeVisible();
    await box.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('heading', { name: 'What Moses could do' })).toBeVisible();
    await expect(act(page, 'Turn off access')).toHaveCount(0);
  });
}

test('who has every branch by name moves nowhere with another role', async ({ page }) => {
  const branches = ['Ishaka', 'Mbarara'];
  await answers(page, ONE, { json: { ...MOSES, branches, branch_ids: OWNER.branches.map(({ id }) => id) } });
  await page.goto(HERE);
  await act(page, 'Change role or branch').click();
  await page.getByLabel('New role').selectOption('Cashier');
  const says = page.getByRole('dialog').getByRole('status');
  await expect(says).toContainText('Moses can no longer');
  await expect(says).not.toContainText('from now on');
});

test('who is signed out sees nothing of a user, and comes back here', async ({ page, request }) => {
  const back = `/sign-in?back=${encodeURIComponent(HERE)}`;
  const answer = await request.get(HERE, { maxRedirects: 0 });
  expect([answer.status(), answer.headers().location]).toEqual([307, back]);
  await answers(page, ONE, problem(401, 'NOT_SIGNED_IN'));
  await page.goto(HERE);
  await expect(page).toHaveURL(back);
});

test('who was turned on is not shown as off when they can not be read again', async ({ page }) => {
  await answers(page, ONE, { json: { ...MOSES, status: 'off', phones: [] } }, problem(400, 'VALIDATION_FAILED'), {
    json: MOSES,
  });
  await answers(page, `${ONE}/turn-on`, { status: 204 });
  await page.goto(HERE);
  await act(page, 'Turn on access').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Turn on access' }).click();
  await expect(page.getByText("Moses's access is on")).toBeVisible();
  await expect(act(page, 'Turn on access')).toHaveCount(0);
  await button(page, 'Try again').click();
  await expect(act(page, 'Turn off access')).toBeVisible();
});
