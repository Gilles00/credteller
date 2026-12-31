// The authenticator app of a main admin after it is set up: taken away, another phone, new codes, and the notices.
import { expect, test, type Page } from '@playwright/test';

import type { MyApp } from '@credteller/api-client';

import { ADMIN, APP, FINANCE, answers, axe, button, isPhone, problem, signInAs, title } from './made-up-answers.ts';
import { JAMES, MAIN_ADMIN, STAFF, one } from './staff-answers.ts';

const MINE = `/users/${ADMIN.id}`;
const CODES = Array.from({ length: 8 }, (_, index) => `01ab-23cd-45ef-6789-0ab${String(index)}`);
const written = (page: Page) => page.getByRole('checkbox', { name: 'I have written them down' });
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });
const fits = async (page: Page): Promise<void> => {
  expect(await axe(page)).toEqual([]);
  if (isPhone(page)) await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (isPhone(page)) await page.setViewportSize({ width: 393, height: 852 });
};
const app = (page: Page, ...these: Partial<MyApp>[]) =>
  answers(page, 'me/app', ...these.map((one) => ({ json: { ...APP, ...one } })));
const onMyPage = async (page: Page): Promise<void> => {
  await answers(page, `users/${ADMIN.id}`, {
    json: one({ id: ADMIN.id, name: ADMIN.name, is_me: true, role_id: MAIN_ADMIN.id, has_app: true }),
  });
  await page.goto(MINE);
  await expect(page.getByRole('heading', { name: 'Your authenticator app' })).toBeVisible();
};

test.beforeEach(async ({ page }) => {
  await signInAs(page, ADMIN);
});

test('a main admin takes the app of another away, with a reason', async ({ page }) => {
  await answers(page, `users/${JAMES.id}`, { json: one({ has_app: true }) }, { json: one() });
  const sent = await answers(page, `users/${JAMES.id}/take-app-away`, problem(409, 'CONFLICT'), { status: 204 });
  await page.goto(`/users/${JAMES.id}`);
  await button(page, 'Take the app away').click();
  const box = dialog(page, "Take James Okot's app away?");
  await expect(box.getByText('Call James first')).toBeVisible();
  await expect(box.getByText('but never what it is')).toBeVisible();
  await box.getByRole('button', { name: 'Take the app away' }).click();
  await expect(box.getByText('Type the reason.')).toBeVisible();
  await box.getByLabel('Reason (kept in the audit log)').fill('The phone was stolen.');
  await fits(page);
  await box.getByRole('button', { name: 'Take the app away' }).click();
  await expect(box.getByRole('alert')).toBeVisible();
  await box.getByRole('button', { name: 'Take the app away' }).click();
  await expect(page.getByText("James's app is taken away")).toBeVisible();
  await expect(button(page, 'Take the app away')).toHaveCount(0);
  expect(sent).toEqual([{ reason: 'The phone was stolen.' }, { reason: 'The phone was stolen.' }]);
});

test('who has no app has none to take away, and one’s own is not taken away here', async ({ page }) => {
  const asked = await app(page, {});
  await answers(page, `users/${JAMES.id}`, { json: one() });
  await page.goto(`/users/${JAMES.id}`);
  await expect(page.getByRole('heading', { name: 'What James can do' })).toBeVisible();
  await expect(button(page, 'Take the app away')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Your authenticator app' })).toHaveCount(0);
  await onMyPage(page);
  await expect(page.getByText('You have 8 codes left for when you lose your phone.')).toBeVisible();
  await expect(button(page, 'Take the app away')).toHaveCount(0);
  expect(asked.length).toBeGreaterThan(0);
});

test('new codes stay on the page until they are written down', async ({ page }) => {
  let now: MyApp = { ...APP, codes_left: 0, codes_seen: false };
  await page.route('**/api/v1/staff/me/app', (route) => route.fulfill({ json: now }));
  const made = await answers(page, 'me/app/codes', problem(503, 'UNAVAILABLE'), { json: { write_down: CODES } });
  const seen = await answers(page, 'me/app/codes/seen', problem(503, 'UNAVAILABLE'), { status: 204 });
  await answers(page, 'users', { json: STAFF });
  await page.goto('/users');
  await onMyPage(page);
  await expect(page.getByText('You have no codes for a lost phone')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to my page' })).toHaveCount(0);
  await fits(page);
  await button(page, 'Make new codes').click();
  const sure = dialog(page, 'Make new codes?');
  await sure.getByRole('button', { name: 'Make new codes' }).click();
  await expect(sure.getByRole('alert')).toBeVisible();
  await expect(sure.getByText('may have stopped already')).toBeVisible();
  await sure.getByRole('button', { name: 'Make new codes' }).click();

  const box = dialog(page, 'Write these codes down');
  await expect(box.getByRole('listitem')).toHaveText(CODES);
  await fits(page);
  await expect(box.getByText('If you lose your phone, one of these codes')).toBeFocused();
  // After a few, the browser closes a pop-up without asking.
  const escapes = async (): Promise<void> => {
    for (let times = 0; times < 6; times += 1) await page.keyboard.press('Escape');
  };
  for (const leaves of [escapes, () => page.goBack(), () => box.getByRole('button', { name: 'Done' }).click()]) {
    await leaves();
    await expect(box.getByText('Write them down first, and then tick this box.')).toBeVisible();
    await expect(box.getByRole('listitem')).toHaveText(CODES);
  }
  expect(seen).toEqual([]);
  await written(page).check();
  await escapes();
  await expect(box.getByRole('listitem')).toHaveText(CODES);
  await expect(box.getByText('Write them down first')).toHaveCount(0);
  await box.getByRole('button', { name: 'Done' }).click();
  await expect(box.getByRole('alert')).toBeVisible();
  now = APP;
  await box.getByRole('button', { name: 'Done' }).click();
  await expect(box).toHaveCount(0);
  await expect(page.getByText('You have 8 codes left for when you lose your phone.')).toBeVisible();
  await expect(page.getByText('You have no codes for a lost phone')).toHaveCount(0);
  await expect(page.getByText('01ab')).toHaveCount(0);
  // The way back is as long as it was.
  await expect(page.getByText('Your new codes work now')).toBeVisible();
  await expect(page).toHaveURL(MINE);
  await page.goBack();
  await expect(page).toHaveURL('/users');
  expect(made).toHaveLength(2);
  expect(seen).toEqual([{ code: CODES[0] }, { code: CODES[0] }]);
});

test('codes that stopped meanwhile don’t count as written down', async ({ page }) => {
  await app(page, { codes_seen: false });
  await answers(page, 'me/app/codes', { json: { write_down: CODES } });
  await answers(page, 'me/app/codes/seen', problem(409, 'CONFLICT'));
  await onMyPage(page);
  await button(page, 'Make new codes').click();
  await dialog(page, 'Make new codes?').getByRole('button', { name: 'Make new codes' }).click();
  await written(page).check();
  await button(page, 'Done').click();
  await expect(page.getByText('The codes that you just wrote down don’t work')).toBeVisible();
  await expect(page.getByText('Your new codes work now')).toHaveCount(0);
  await fits(page);
  await expect(page.getByText('01ab')).toHaveCount(0);
  await expect(page.getByText('Did you write down your codes for a lost phone?')).toBeVisible();
});

test('who is signed out meanwhile signs in again, and isn’t stuck with the codes', async ({ page }) => {
  await answers(page, 'me/app/codes', { json: { write_down: CODES } });
  await answers(page, 'me/app/codes/seen', problem(401, 'NOT_SIGNED_IN'));
  await onMyPage(page);
  await button(page, 'Make new codes').click();
  await dialog(page, 'Make new codes?').getByRole('button', { name: 'Make new codes' }).click();
  await written(page).check();
  await button(page, 'Done').click();
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByText('01ab')).toHaveCount(0);
});

test('someone else who signs in meanwhile sees nothing of the codes, also when they stay on the page', async ({
  page,
}) => {
  await answers(page, 'me/app/codes', { json: { write_down: CODES } });
  await onMyPage(page);
  await button(page, 'Make new codes').click();
  await dialog(page, 'Make new codes?').getByRole('button', { name: 'Make new codes' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: '01ab' })).toHaveCount(8);
  await signInAs(page, { ...ADMIN, id: FINANCE.id, name: 'Gloria Atim' });
  const asks = page.waitForEvent('dialog');
  // Two windows side by side: this one was never hidden.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await (await asks).dismiss();
  await expect(page.getByText('01ab').first()).toBeHidden();
});

test('a second try to say that they have the codes is looked at anew', async ({ page }) => {
  await answers(page, 'me/app/codes', { json: { write_down: CODES } });
  const keys: (string | undefined)[] = [];
  await page.route('**/api/v1/staff/me/app/codes/seen', (route) => {
    keys.push(route.request().headers()['idempotency-key']);
    return keys.length === 1 ? route.abort() : route.fulfill(problem(409, 'CONFLICT'));
  });
  await onMyPage(page);
  await button(page, 'Make new codes').click();
  await dialog(page, 'Make new codes?').getByRole('button', { name: 'Make new codes' }).click();
  await written(page).check();
  await button(page, 'Done').click();
  await expect(dialog(page, 'Write these codes down').getByRole('alert')).toBeVisible();
  await button(page, 'Done').click();
  await expect(page.getByText('The codes that you just wrote down don’t work')).toBeVisible();
  expect(new Set(keys).size).toBe(2);
});

test('the pop-up that asks who it is stays on top, however often someone presses Escape', async ({ page }) => {
  await answers(page, 'confirm/start', { json: { how: 'app' } });
  await answers(page, 'me/app/other-phone', problem(403, 'NOT_CONFIRMED'));
  let answer = (): void => undefined;
  await page.route('**/api/v1/staff/confirm', async (route) => {
    await new Promise<void>((done) => {
      answer = done;
    });
    await route.fulfill(problem(422, 'WRONG_APP_CODE'));
  });
  await onMyPage(page);
  await button(page, 'Use another phone').click();
  await button(page, 'Sign out and go on').click();
  const field = page.getByLabel('The 6-digit code');
  await field.fill('482190');
  const sent = page.waitForRequest('**/api/v1/staff/confirm');
  await button(page, 'Continue').click();
  await sent;
  for (let times = 0; times < 7; times += 1) await page.keyboard.press('Escape');
  answer();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await field.click();
  await expect(field).toBeFocused();
});

test('for another phone one shows first that it is them, and signs in again', async ({ page }) => {
  await answers(page, 'confirm/start', { json: { how: 'app' } });
  const typed = await answers(page, 'confirm', { status: 204 });
  const sent = await answers(page, 'me/app/other-phone', problem(403, 'NOT_CONFIRMED'), { status: 204 });
  await onMyPage(page);
  await button(page, 'Use another phone').click();
  const box = dialog(page, 'Use another phone?');
  await fits(page);
  await box.getByRole('button', { name: 'Sign out and go on' }).click();
  await page.getByLabel('The 6-digit code').fill('482190');
  await button(page, 'Continue').click();
  await expect(page).toHaveURL('/sign-in');
  await expect(title(page, 'CredTeller staff')).toBeVisible();
  expect([typed, sent.length]).toEqual([[{ typed: '482190' }], 2]);
});

test('what would lock a main admin out is said where they begin', async ({ page }) => {
  await app(page, { codes_seen: false, main_admins: 1 });
  await answers(page, 'users', { json: STAFF });
  for (const address of ['/', '/users']) {
    await page.goto(address);
    await expect(page.getByText('Did you write down your codes for a lost phone?')).toBeVisible();
    await expect(page.getByText('You are the only main admin')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go to my page' })).toHaveAttribute('href', MINE);
    await fits(page);
  }
});

test('nobody else is told, and nothing is asked for them', async ({ page }) => {
  await signInAs(page, FINANCE);
  const asked = await app(page, { codes_left: 0, main_admins: 1 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 }).filter({ visible: true })).toBeVisible();
  await expect(page.getByText('You are the only main admin')).toHaveCount(0);
  expect(asked).toEqual([]);
});
