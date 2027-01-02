// One member of staff: what they can do, another role, access off and on again, each with a reason.
import { expect, test, type Page } from '@playwright/test';

import type { OneStaffUser } from '@credteller/api-client';

import { ADMIN, FINANCE, answers, axe, button, isPhone, problem, signInAs, title } from './made-up-answers.ts';
import { DISPUTES, JAMES, MAIN_ADMIN, one } from './staff-answers.ts';

const HERE = `/users/${JAMES.id}`;
const ONE = `users/${JAMES.id}`;
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });
const press = (page: Page, name: string) => button(page, name).filter({ visible: true }).click();
const reason = (page: Page) => page.getByLabel('Reason (kept in the audit log)');
const fits = async (page: Page): Promise<void> => {
  expect(await axe(page)).toEqual([]);
  if (isPhone(page)) await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (isPhone(page)) await page.setViewportSize({ width: 393, height: 852 });
};
const opened = async (page: Page, ...users: OneStaffUser[]): Promise<void> => {
  await answers(page, ONE, ...users.map((json) => ({ json })));
  await page.goto(HERE);
  await expect(title(page, 'James Okot').filter({ visible: true })).toBeVisible();
};

/** Loses the first answer, as a bad connection does, and tells which keys came. */
const losesOne = async (page: Page, address: string): Promise<(string | undefined)[]> => {
  const keys: (string | undefined)[] = [];
  await page.route(`**/api/v1/staff/${address}`, async (route) => {
    keys.push(route.request().headers()['idempotency-key']);
    await (keys.length === 1 ? route.abort() : route.fulfill({ status: 204 }));
  });
  return keys;
};

test.beforeEach(async ({ page }) => {
  await signInAs(page, ADMIN);
});

test('a main admin sees what someone can do, and their details', async ({ page }) => {
  await opened(page, one());
  await expect(page.getByRole('heading', { name: 'What James can do' })).toBeVisible();
  await expect(page.getByText('Can change', { exact: true })).toHaveCount(1);
  await expect(page.getByText('Can see', { exact: true })).toHaveCount(2);
  await expect(page.getByText('No access', { exact: true })).toHaveCount(11);
  await expect(page.getByText('0772 ••• 640')).toBeVisible();
  await expect(page.getByText('Password and a code')).toBeVisible();
  await expect(page.getByText('Joined', { exact: true })).toBeVisible();
  await expect(page.getByText('something_new')).toHaveCount(0);
  await expect(page.getByText('Changed something')).toBeVisible();
  if (!isPhone(page)) {
    await expect(page.getByText('Verification officer · added Mon 3 Nov 2025 by Sarah Nambi')).toBeVisible();
  }
  await fits(page);
});

test('nobody else opens it, and nothing is asked for them', async ({ page }) => {
  await signInAs(page, FINANCE);
  const asked = await answers(page, ONE, { json: one() });
  await page.goto(HERE);
  await expect(page.getByRole('heading', { name: "You can't open Users" })).toBeVisible();
  expect(asked).toEqual([]);
});

test('a main admin has no button to change themselves', async ({ page }) => {
  await opened(page, one({ is_me: true, role_id: MAIN_ADMIN.id }));
  await expect(page.getByText('Password and the app')).toBeVisible();
  await expect(page.getByText('Turn the network off')).toBeVisible();
  await expect(button(page, 'Change role')).toHaveCount(0);
  await expect(button(page, 'Turn off access')).toHaveCount(0);
});

test('another role needs a reason, and says what changes', async ({ page }) => {
  await opened(page, one(), one({ role_id: DISPUTES.id }));
  const sent = await answers(page, `${ONE}/role`, problem(409, 'CONFLICT'), { status: 204 });
  await press(page, 'Change role');
  const box = dialog(page, "Change James Okot's role");
  await expect(box.getByText('Now: Verification officer')).toBeVisible();
  await expect(box.getByRole('button', { name: 'Change role' })).toBeDisabled();
  await expect(box.getByRole('option', { name: 'Verification officer' })).toHaveCount(0);
  await box.getByLabel('New role').selectOption('Main admin');
  await expect(box.getByText(/with an authenticator app/)).toBeVisible();
  await box.getByLabel('New role').selectOption('Disputes and consent officer');
  await expect(
    box.getByText(
      'James can decide disputes, audit consent forms, close flags, see a full NIN and see the network. James can no longer verify lenders and see places.',
    ),
  ).toBeVisible();
  await box.getByRole('button', { name: 'Change role' }).click();
  await expect(box.getByText('Type the reason.')).toBeVisible();
  await expect(reason(page)).toBeFocused();
  expect(sent).toEqual([]);
  await fits(page);
  await reason(page).fill(' Daniel is on leave. ');
  await reason(page).press('Enter');
  await expect(box.getByRole('alert')).toBeVisible();
  // The page was read again, and James has it already: what is chosen stays, and is what is sent.
  await expect(box.getByText('James has this role now.')).toBeVisible();
  await expect(box.getByLabel('New role').locator('option:checked')).toHaveText('Disputes and consent officer');
  await box.getByRole('button', { name: 'Change role' }).click();
  await expect(box).toHaveCount(0);
  await expect(page.getByText("James's role is changed")).toBeVisible();
  expect(sent).toEqual(Array(2).fill({ role: DISPUTES.id, reason: 'Daniel is on leave.' }));
  await expect(page.getByText('Can change', { exact: true })).toHaveCount(3);
});

test('access goes off with a reason, and on again', async ({ page }) => {
  await opened(page, one(), one({ status: 'off' }), one());
  const off = await answers(page, `${ONE}/turn-off`, { status: 204 });
  const on = await answers(page, `${ONE}/turn-on`, { status: 204 });
  await press(page, 'Turn off access');
  const box = dialog(page, "Turn off James Okot's access?");
  await expect(box.getByText('Everything James did stays in the audit log.')).toBeVisible();
  await fits(page);
  await reason(page).fill('James has left CredTeller.');
  await box.getByRole('button', { name: 'Turn off access' }).click();
  await expect(page.getByText("James's access is off")).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What James could do' })).toBeFocused();
  await expect(button(page, 'Turn off access')).toHaveCount(0);
  await press(page, 'Turn on access');
  await reason(page).fill('James came back.');
  await dialog(page, "Turn on James Okot's access?").getByRole('button', { name: 'Turn on access' }).click();
  await expect(page.getByRole('heading', { name: 'What James can do' })).toBeVisible();
  expect([off, on]).toEqual([[{ reason: 'James has left CredTeller.' }], [{ reason: 'James came back.' }]]);
});

for (const [does, address, status] of [
  ['Turn off access', 'turn-off', 'active'],
  ['Turn on access', 'turn-on', 'off'],
  ['Change role', 'role', 'active'],
] as const) {
  test(`after a lost answer the same is sent once more: ${does}`, async ({ page }) => {
    await opened(page, one({ status }));
    const keys = await losesOne(page, `${ONE}/${address}`);
    await press(page, does);
    const box = page.getByRole('dialog');
    if (address === 'role') await box.getByLabel('New role').selectOption('Support');
    await reason(page).fill('More work.');
    await box.getByRole('button', { name: does }).click();
    await expect(box.getByRole('alert')).toBeVisible();
    await box.getByRole('button', { name: does }).click();
    await expect(box).toHaveCount(0);
    expect(keys[0]).toBeTruthy();
    expect(keys).toEqual([keys[0], keys[0]]);
  });
}

test('who is not there, and an address that is none', async ({ page }) => {
  await answers(page, ONE, problem(404, 'NOT_FOUND'));
  await page.goto(HERE);
  await expect(button(page, 'Try again')).toBeVisible();
  expect((await page.goto('/users/none'))?.status()).toBe(404);
});
