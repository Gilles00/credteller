// A main admin and CredTeller's staff: the list, finding someone, adding one, and an email that came back.
import { expect, test, type Page } from '@playwright/test';

import { ADMIN, FINANCE, answers, axe, button, isPhone, problem, signInAs, title } from './made-up-answers.ts';
import { JAMES, STAFF, SUPPORT, invited } from './staff-answers.ts';

const HERE = '/users';
const WITH_BACK = {
  ...STAFF,
  users: [invited({ delivery: 'did_not_arrive', reason: 'no_such_address' }), ...STAFF.users],
};
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });
const shown = (page: Page, text: string | RegExp) => page.getByText(text, { exact: true }).filter({ visible: true });
const add = (page: Page) => button(page, 'Add a user').filter({ visible: true });
const rows = (page: Page) =>
  isPhone(page)
    ? page.getByRole('list', { name: 'CredTeller staff' }).getByRole('listitem')
    : page.getByRole('table', { name: 'CredTeller staff' }).locator('tbody tr');
const open = async (page: Page, name: string): Promise<void> => {
  // On a phone the row itself is the button.
  await page
    .getByRole('button', { name: isPhone(page) ? new RegExp(name) : `Open ${name}` })
    .filter({ visible: true })
    .click();
};
const fits = async (page: Page): Promise<void> => {
  expect(await axe(page)).toEqual([]);
  const size = page.viewportSize();
  if (isPhone(page)) await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (size) await page.setViewportSize(size);
};

test.beforeEach(async ({ page }) => {
  await signInAs(page, ADMIN);
});

test('a main admin sees all staff, and what each one works on', async ({ page }) => {
  await answers(page, 'users', { json: WITH_BACK });
  await page.goto(HERE);
  await expect(title(page, 'Users').filter({ visible: true })).toBeVisible();
  await expect(rows(page)).toHaveCount(6);
  await expect(shown(page, 'Sarah Nambi (you)')).toBeVisible();
  await expect(shown(page, 'Did not arrive')).toBeVisible();
  await expect(shown(page, 'Access off')).toBeVisible();
  if (isPhone(page)) {
    await expect(shown(page, 'Main admin · Everything')).toBeVisible();
    await expect(shown(page, 'Sales rep · Own lenders only')).toBeVisible();
    await expect(shown(page, 'Support · no such address')).toBeVisible();
  } else {
    await expect(shown(page, 'Lenders manage their own users.')).toHaveCount(0);
    await expect(page.getByText('Lenders manage their own users.')).toBeVisible();
    await expect(shown(page, 'Verification')).toHaveCount(2); // the menu too
    await expect(shown(page, 'Payments, plans and prices, free access, 1 more')).toBeVisible();
    await expect(shown(page, 'Not yet')).toBeVisible();
    await expect(shown(page, 'james@example.com')).toBeVisible();
  }
  await expect(page.getByRole('link', { name: /James Okot/ }).filter({ visible: true })).toHaveAttribute(
    'href',
    `/users/${JAMES.id}`,
  );
  await fits(page);
});

test('nobody else opens it, and nothing is asked for them', async ({ page }) => {
  await signInAs(page, FINANCE);
  const asked = await answers(page, 'users', { json: STAFF });
  await page.goto(HERE);
  await expect(page.getByRole('heading', { name: "You can't open Users" })).toBeVisible();
  await expect(add(page)).toHaveCount(0);
  expect(asked).toEqual([]);
});

test('a list that did not load can be tried again', async ({ page }) => {
  await answers(page, 'users', problem(403, 'NOT_ALLOWED'), { json: STAFF });
  await page.goto(HERE);
  await button(page, 'Try again').click();
  await expect(rows(page)).toHaveCount(5);
});

test('someone is found by name, email, role or number, and by whether they have access', async ({ page }) => {
  await answers(page, 'users', { json: STAFF });
  await page.goto(HERE);
  const field = page.getByRole('searchbox', { name: 'Name, phone, email or role' });
  for (const [typed, found] of [
    ['okot', 1],
    ['PEACE@', 1],
    ['support', 1],
    ['0772 555 640', 1],
    ['+256 772 555640', 1],
    ['0772 555 641', 0],
    ['555', 0],
    ['nobody', 0],
  ] as const) {
    await field.fill(typed);
    await expect(rows(page), typed).toHaveCount(found);
  }
  await expect(page.getByRole('heading', { name: 'Nobody found' })).toBeVisible();
  await expect(page.getByRole('status').getByText('0 users found')).toBeAttached();
  await fits(page);
  await button(page, 'Clear search').click();
  await expect(rows(page)).toHaveCount(5);
  await page.getByRole('radio', { name: 'Access off 1' }).check();
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole('radio', { name: 'Access off 1' }).press('ArrowLeft');
  await expect(page.getByRole('radio', { name: 'Invited 0' })).toBeChecked();
  await expect(rows(page)).toHaveCount(0);
});

async function fill(page: Page): Promise<void> {
  await page.getByLabel('Full name').fill(' Isaac Opio ');
  await page.getByLabel('Email', { exact: true }).fill('isaac@example.com');
  await page.getByLabel('Role', { exact: true }).selectOption('Support');
}

test('a main admin adds someone, who gets one invitation also after a lost answer', async ({ page }) => {
  let sent = false;
  const keys: (string | undefined)[] = [];
  const bodies: unknown[] = [];
  await page.route('**/api/v1/staff/users', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: sent ? { ...STAFF, users: [invited(), ...STAFF.users] } : STAFF });
    }
    keys.push(route.request().headers()['idempotency-key']);
    bodies.push(route.request().postDataJSON());
    if (keys.length === 1) return route.abort();
    sent = true;
    return route.fulfill({ status: 201, json: { id: invited().id } });
  });
  await page.goto(HERE);
  await add(page).click();
  const box = dialog(page, 'Add a user');
  await button(page, 'Send invitation').click();
  await expect(box.getByText('Type their full name, on one line.')).toBeVisible();
  await expect(page.getByLabel('Full name')).toBeFocused();
  await expect(page.getByLabel('Role', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  expect(bodies).toEqual([]);
  await fill(page);
  await expect(box.getByText('What Support can do')).toBeVisible();
  await expect(
    box.getByText(
      'Log calls with lenders and answer what lenders say. See verification, the network, disputes, payments and places. No settings, no full NIN.',
    ),
  ).toBeVisible();
  await fits(page);
  await page.getByLabel('Email', { exact: true }).press('Enter');
  await expect(box.getByRole('alert')).toBeVisible();
  await button(page, 'Send invitation').click();
  await expect(box).toHaveCount(0);
  await expect(page.getByRole('status').getByText('Invitation sent to Isaac Opio')).toBeVisible();
  await expect(page.getByText("Isaac can't see anything until the password is set.")).toBeVisible();
  await expect(rows(page)).toHaveCount(6);
  expect(bodies).toEqual(Array(2).fill({ name: 'Isaac Opio', email: 'isaac@example.com', role: SUPPORT.id }));
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  expect(await axe(page)).toEqual([]);
});

test('an address that is in use, and a wrong number, are said at the field', async ({ page }) => {
  const refusals = [problem(422, 'VALIDATION_FAILED', { phone: ['Not a number.'] }), problem(409, 'EMAIL_IN_USE')];
  await page.route('**/api/v1/staff/users', (route) =>
    route.fulfill(route.request().method() === 'GET' ? { json: STAFF } : refusals.shift()),
  );
  await page.goto(HERE);
  await add(page).click();
  await fill(page);
  await page.getByLabel('Phone number').fill('0772');
  await button(page, 'Send invitation').click();
  await expect(page.getByText('Type a phone number, such as 0772 640 318, or leave it empty.')).toBeVisible();
  await expect(page.getByLabel('Phone number')).toBeFocused();
  await page.getByLabel('Phone number').fill('');
  await button(page, 'Send invitation').click();
  await expect(page.getByLabel('Email', { exact: true })).toBeFocused();
  await expect(page.getByLabel('Full name')).toHaveValue(' Isaac Opio ');
});

test('an email that did not arrive is sent to the right address, or cancelled', async ({ page }) => {
  await answers(page, 'users', { json: WITH_BACK });
  const again = await answers(page, 'users/*/invitation', { status: 204 });
  const cancelled = await answers(page, 'users/*/invitation/cancel', { status: 204 });
  await page.goto(HERE);
  await open(page, 'Isaac Opio');
  const box = dialog(page, 'The email did not arrive');
  await expect(box.getByText('No such address')).toBeVisible();
  await expect(box.getByText('Isaac can join only with the newest link.', { exact: true })).toBeVisible();
  await fits(page);
  await page.getByLabel('Email', { exact: true }).fill('isaac.o@example.com');
  await button(page, 'Send again').click();
  await expect(page.getByText('Invitation sent to Isaac Opio')).toBeVisible();
  expect(again).toEqual([{ email: 'isaac.o@example.com' }]);
  await open(page, 'Isaac Opio');
  await button(page, 'Cancel the invitation').click();
  await expect(page.getByText('The invitation is cancelled')).toBeVisible();
  expect(cancelled).toHaveLength(1);
});

test('who has not shown for a while that it is them, is asked for the app first', async ({ page }) => {
  await answers(page, 'users', { json: WITH_BACK });
  const sent = await answers(page, 'users/*/invitation', problem(403, 'NOT_CONFIRMED'), { status: 204 });
  await answers(page, 'confirm/start', { json: { how: 'app' } });
  const typed = await answers(page, 'confirm', problem(422, 'WRONG_APP_CODE'), { status: 204 });
  await page.goto(HERE);
  await open(page, 'Isaac Opio');
  await button(page, 'Send again').click();
  const field = dialog(page, 'Is it still you?').getByRole('textbox');
  await field.fill('111111');
  await field.press('Enter');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await field.fill('222222');
  await field.press('Enter');
  await expect(page.getByText('Invitation sent to Isaac Opio')).toBeVisible();
  expect(typed).toHaveLength(2);
  expect(sent).toHaveLength(2);
});
