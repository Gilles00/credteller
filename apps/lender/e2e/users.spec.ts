// An owner and the users of their business: the list, adding one, no room, an email that came back, and "Is it still you?".
import { expect, test, type Page } from '@playwright/test';

import {
  CASHIER,
  OWNER,
  USERS,
  answers,
  axe,
  button,
  invited,
  isPhone,
  problem,
  signInAs,
  title,
} from './made-up-answers.ts';

const HERE = '/settings/users';
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });
const shown = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true });
const add = (page: Page) => button(page, 'Add a user').filter({ visible: true });
const BACK = invited('Allan Mugume', 'allan@example.com', { delivery: 'did_not_arrive', reason: 'no_such_address' });
const WITH_BACK = { ...USERS, users: [...USERS.users.slice(0, 3), BACK] };
const FULL = { ...USERS, places: { ...USERS.places, used: 6 } };

const open = async (page: Page, name: string): Promise<void> => {
  // On a phone the row itself is the button.
  await page
    .getByRole('button', { name: isPhone(page) ? new RegExp(name) : `Open ${name}` })
    .filter({ visible: true })
    .click();
};

async function fill(page: Page): Promise<void> {
  await page.getByLabel('Full name').fill(' Patience Atuhaire ');
  await page.getByLabel('Email', { exact: true }).fill('patience@example.com');
  await page.getByLabel('Role', { exact: true }).selectOption('Cashier');
  await page.getByLabel('Branch').selectOption('Mbarara');
}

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

test('the owner sees everyone, where they work, and how many more fit', async ({ page }) => {
  await answers(page, 'users', { json: USERS });
  await page.goto(HERE);
  await expect(page.getByRole('heading', { name: '4 of 6 users' })).toBeVisible();
  await expect(title(page, 'Users and roles')).toBeVisible();
  await expect(page.getByText('Your plan has 3 users for each branch, and you have 2 branches.')).toBeVisible();
  await expect(shown(page, 'Brian Kato (you)')).toBeVisible();
  await expect(shown(page, 'Invited')).toBeVisible();
  if (isPhone(page)) {
    await expect(shown(page, 'Owner · both branches')).toBeVisible();
    await expect(shown(page, 'Cashier · Mbarara · email sent')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/more');
  } else {
    await expect(shown(page, '0782 ••• 114')).toBeVisible();
    await expect(shown(page, 'Both branches')).toHaveCount(2);
    await expect(shown(page, 'Not yet')).toBeVisible();
    await expect(shown(page, /19 Dec.*16:40/)).toHaveCount(3);
    await expect(page.getByRole('link', { name: 'See plans' })).toHaveAttribute('href', '/settings/plans');
    await expect(page.locator('nav[aria-label=Menu] a[aria-current=page]:visible')).toHaveText('Settings');
  }
  await fits(page);
});

test('nobody else opens it, and nothing is asked for them', async ({ page }) => {
  await signInAs(page, CASHIER);
  const asked = await answers(page, 'users', { json: USERS });
  await page.goto(HERE);
  await expect(page.getByRole('heading', { name: "You can't open Users and roles" })).toBeVisible();
  await expect(add(page)).toHaveCount(0);
  expect(asked).toEqual([]);
});

test('a list that did not load can be tried again', async ({ page }) => {
  await answers(page, 'users', problem(403, 'NOT_ALLOWED'), { json: USERS });
  await page.goto(HERE);
  await button(page, 'Try again').click();
  await expect(page.getByRole('heading', { name: '4 of 6 users' })).toBeVisible();
});

test('an owner adds a cashier, who gets one invitation also after a lost answer', async ({ page }) => {
  const patience = invited('Patience Atuhaire', 'patience@example.com', { delivery: 'waiting' });
  let sent = false;
  const keys: (string | undefined)[] = [];
  const bodies: unknown[] = [];
  await page.route('**/api/v1/users', async (route) => {
    if (route.request().method() === 'GET') {
      const now = sent ? { ...USERS, places: { ...USERS.places, used: 5 }, users: [...USERS.users, patience] } : USERS;
      return route.fulfill({
        json: { ...now, users: now.users.map((one, n) => ({ ...one, id: `${one.id}${String(n)}` })) },
      });
    }
    keys.push(route.request().headers()['idempotency-key']);
    bodies.push(route.request().postDataJSON());
    if (keys.length === 1) return route.abort();
    sent = true;
    return route.fulfill({ status: 201, json: { id: patience.id } });
  });
  await page.goto(HERE);
  await add(page).click();
  const box = dialog(page, 'Add a user');
  await expect(box).toBeVisible();
  await button(page, 'Send invitation').click();
  await expect(box.getByText('Type their full name, on one line.')).toBeVisible();
  await expect(page.getByLabel('Full name')).toBeFocused();
  await expect(page.getByLabel('Role', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  expect(bodies).toEqual([]);
  await fill(page);
  await expect(box.getByText('What a cashier can do')).toBeVisible();
  await expect(
    box.getByText('Record repayments and give receipts. See borrowers and loans at Mbarara. Nothing else.'),
  ).toBeVisible();
  await fits(page);
  await page.getByLabel('Email', { exact: true }).press('Enter');
  await expect(box.getByRole('alert')).toBeVisible();
  await button(page, 'Send invitation').click();
  await expect(box).toHaveCount(0);
  await expect(page.getByRole('status').getByText('Invitation sent to Patience Atuhaire')).toBeVisible();
  await expect(page.getByText('Patience takes one of your 6 users.')).toBeVisible();
  await expect(page.getByRole('heading', { name: '5 of 6 users' })).toBeVisible();
  expect(bodies[0]).toEqual({
    name: 'Patience Atuhaire',
    email: 'patience@example.com',
    role: USERS.roles[0]?.id,
    branches: [OWNER.branches[0]?.id],
  });
  expect(bodies[1]).toEqual(bodies[0]);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  expect(await axe(page)).toEqual([]);
});

test('an address that is in use, and a wrong number, are said at the field', async ({ page }) => {
  await page.route('**/api/v1/users', (route) => route.fulfill({ json: USERS }));
  await page.goto(HERE);
  await add(page).click();
  await fill(page);
  await page.getByLabel('Phone number').fill('0772');
  let times = 0;
  await page.route('**/api/v1/users', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: USERS });
    times += 1;
    const wrong = { title: 'x', status: 422, code: 'VALIDATION_FAILED', fields: { phone: ['Not a phone number.'] } };
    return route.fulfill(
      times === 1
        ? { status: 422, contentType: 'application/problem+json', body: JSON.stringify(wrong) }
        : problem(409, 'EMAIL_IN_USE'),
    );
  });
  await button(page, 'Send invitation').click();
  await expect(page.getByText('Type a phone number, such as 0772 640 318, or leave it empty.')).toBeVisible();
  await expect(page.getByLabel('Phone number')).toBeFocused();
  await page.getByLabel('Phone number').fill('');
  await button(page, 'Send invitation').click();
  await expect(page.getByLabel('Email', { exact: true })).toBeFocused();
  await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('Full name')).toHaveValue(' Patience Atuhaire ');
  expect(await axe(page)).toEqual([]);
});

test('without room there are three ways to make some', async ({ page }) => {
  await answers(page, 'users', { json: FULL });
  await page.goto(HERE);
  await expect(page.getByText('To add someone, turn off a user, change plan or add a branch.')).toBeVisible();
  const box = dialog(page, "You've used all 6 users");
  await add(page).click();
  await expect(box.getByRole('radio')).toHaveCount(3);
  await expect(box.getByRole('radio', { name: 'Change plan' })).toBeChecked();
  await fits(page);
  await box.getByRole('radio', { name: 'Turn off a user' }).check();
  await button(page, 'Continue').click();
  await expect(box).toHaveCount(0);
  await expect(page).toHaveURL(HERE);
  await add(page).click();
  await box.getByRole('radio', { name: 'Add a branch' }).check();
  await button(page, 'Continue').click();
  await expect(page).toHaveURL('/settings/branches');
  await expect(title(page, 'Branches')).toBeVisible();
});

test('when the last place goes meanwhile, what was typed stays', async ({ page }) => {
  let full = false;
  await page.route('**/api/v1/users', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: full ? FULL : USERS });
    full = true;
    return route.fulfill(problem(409, 'NO_USERS_LEFT'));
  });
  await page.goto(HERE);
  await add(page).click();
  await fill(page);
  await button(page, 'Send invitation').click();
  await expect(dialog(page, "You've used all 6 users")).toBeVisible();
  await expect(page.getByRole('heading', { name: '6 of 6 users', includeHidden: true })).toBeAttached();
  await button(page, 'Cancel').click();
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('patience@example.com');
});

test('an email that did not arrive is sent to the right address, or cancelled', async ({ page }) => {
  await answers(page, 'users', { json: WITH_BACK });
  const again = await answers(page, 'users/*/invitation', { status: 204 });
  const cancelled = await answers(page, 'users/*/invitation/cancel', { status: 204 });
  await page.goto(HERE);
  await expect(shown(page, 'Did not arrive')).toBeVisible();
  await open(page, 'Allan Mugume');
  await button(page, 'Close').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect([again, cancelled], 'only looking changes nothing').toEqual([[], []]);
  await open(page, 'Allan Mugume');
  const box = dialog(page, 'The email did not arrive');
  await expect(box.getByText('No such address')).toBeVisible();
  await expect(box.getByText('The old link stops working')).toBeVisible();
  await fits(page);
  await page.getByLabel('Email', { exact: true }).fill('');
  await button(page, 'Send again').click();
  await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Email', { exact: true }).fill('allan.m@example.com');
  await button(page, 'Send again').click();
  await expect(page.getByText('Invitation sent to Allan Mugume')).toBeVisible();
  expect(again).toEqual([{ email: 'allan.m@example.com' }]);
  await open(page, 'Allan Mugume');
  await button(page, 'Cancel the invitation').click();
  await expect(page.getByText('The invitation is cancelled')).toBeVisible();
  expect(cancelled).toHaveLength(1);
});

test('who has not shown for a while that it is them, is asked first, and then it is sent', async ({ page }) => {
  await answers(page, 'users', { json: WITH_BACK });
  const sent = await answers(page, 'users/*/invitation', problem(403, 'NOT_CONFIRMED'), { status: 204 });
  await answers(page, 'confirm/start', { json: { how: 'password' } });
  const typed = await answers(page, 'confirm', problem(422, 'WRONG_OWN_PASSWORD'), { status: 204 });
  await page.goto(HERE);
  await open(page, 'Allan Mugume');
  await button(page, 'Send again').click();
  const box = dialog(page, 'Is it still you?');
  await expect(box).toBeVisible();
  await expect(box.getByLabel('Password')).toBeFocused();
  await fits(page);
  // Who doesn't want to finds everything as it was.
  await box.getByRole('button', { name: 'Cancel' }).click();
  await expect(box).toHaveCount(0);
  await expect(dialog(page, 'The email did not arrive')).toBeVisible();
  expect(sent).toHaveLength(1);
  await page.unroute('**/api/v1/users/*/invitation');
  const later = await answers(page, 'users/*/invitation', problem(403, 'NOT_CONFIRMED'), { status: 204 });
  await button(page, 'Send again').click();
  await box.getByLabel('Password').fill('horse battery 8');
  await box.getByLabel('Password').press('Enter');
  await expect(box.getByLabel('Password')).toHaveAttribute('aria-invalid', 'true');
  await box.getByLabel('Password').fill('horse battery 9');
  await box.getByLabel('Password').press('Enter');
  await expect(page.getByText('Invitation sent to Allan Mugume')).toBeVisible();
  expect(typed).toEqual([{ typed: 'horse battery 8' }, { typed: 'horse battery 9' }]);
  expect(later).toHaveLength(2);
});

test('a session that ended leads to the sign-in page and back here', async ({ page }) => {
  await answers(page, 'users', { json: WITH_BACK });
  await answers(page, 'users/*/invitation', problem(401, 'NOT_SIGNED_IN'));
  await page.goto(HERE);
  await open(page, 'Allan Mugume');
  await button(page, 'Send again').click();
  await expect(page).toHaveURL('/sign-in?back=%2Fsettings%2Fusers');
});
