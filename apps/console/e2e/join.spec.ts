// The link in the email to someone who was added to the staff, and the rules that they read first.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';

import type { ErrorCode } from '@credteller/api-client';

const PROOF = 'made-up_proof';
const PASSWORD = 'horse battery 99';
const ISAAC = { json: { name: 'Isaac Mugisha', role: 'Support' } };
const JOINED = { status: 204 };

type Reply = Parameters<Route['fulfill']>[0];
const problem = (status: number, code: ErrorCode, fields?: Record<string, string[]>): Reply => ({
  status,
  contentType: 'application/problem+json',
  body: JSON.stringify({ title: 'x', status, code, ...(fields ? { fields } : {}) }),
});

/** Gives these answers one after another, the last one for ever, and tells what was sent. */
async function answers(page: Page, address: string, ...replies: Reply[]): Promise<unknown[]> {
  const sent: unknown[] = [];
  await page.route(`**/api/v1/staff/${address}`, async (route) => {
    const reply = replies[Math.min(sent.length, replies.length - 1)];
    sent.push(route.request().postDataJSON());
    await route.fulfill(reply);
  });
  return sent;
}

const axe = async (page: Page): Promise<unknown> => {
  await expect(page).toHaveTitle(/CredTeller/);
  return (await new AxeBuilder({ page }).analyze()).violations;
};
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const first = (page: Page) => page.getByLabel('Password', { exact: true });
const second = (page: Page) => page.getByLabel('Type it again');
const box = (page: Page) => page.getByRole('checkbox', { name: 'I have read the rules for staff' });
const save = (page: Page) => page.getByRole('button', { name: 'Save and go on' });
const ended = (page: Page) => page.getByText("This invitation doesn't work any more");

async function fill(page: Page): Promise<void> {
  await first(page).fill(PASSWORD);
  await second(page).fill(PASSWORD);
  await box(page).check();
}

test('who was invited reads the rules, chooses a password and goes on to sign in', async ({ page }) => {
  const looked = await answers(page, 'invitation', ISAAC);
  const joined = await answers(page, 'join', JOINED);
  const told: string[] = [];
  page.on('request', (request) => told.push(JSON.stringify([request.url().split('#')[0], request.headers()])));
  await page.goto(`/join#${PROOF}`);
  await expect(title(page, 'Welcome, Isaac')).toBeVisible();
  await expect(page.getByText('Your role at CredTeller is Support. Choose a password to start.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await first(page).fill(PASSWORD);
  const opens = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Read the rules' }).click();
  const rules = await opens;
  await expect(title(rules, 'Rules for staff')).toBeVisible();
  await rules.close();
  await expect(first(page)).toHaveValue(PASSWORD);
  await fill(page);
  await save(page).click();
  await expect(title(page, 'Your password is saved')).toBeVisible();
  const signIn = page.getByRole('link', { name: 'Sign in' });
  await expect(signIn).toHaveAttribute('href', '/sign-in');
  await expect(signIn).toBeFocused();
  await expect(signIn).toHaveAccessibleDescription(/^Your password is saved\. Now sign in/);
  await expect(page.locator('input')).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  expect(looked[0]).toEqual({ proof: PROOF });
  expect(joined).toEqual([{ proof: PROOF, password: PASSWORD }]);
  // What a server writes down: neither is in an address or a header.
  expect(told.length).toBeGreaterThan(5);
  expect(told.filter((one) => /made-up_proof|horse|battery/.test(one))).toEqual([]);
});

test('nothing is sent before the password is good, the same twice, and the rules are read', async ({ page }) => {
  await answers(page, 'invitation', ISAAC);
  const joined = await answers(page, 'join', JOINED);
  await page.goto(`/join#${PROOF}`);
  await first(page).fill('elevenchar1');
  await save(page).click();
  await expect(page.getByText('At least 12 characters.')).toBeVisible();
  await expect(first(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(first(page)).toBeFocused();
  await expect(first(page)).toHaveAccessibleDescription('At least 12 characters.');
  await expect(page.getByText('Read the rules first, and then tick this box.')).toBeVisible();
  await expect(box(page)).toHaveAccessibleDescription('Read the rules first, and then tick this box.');
  expect(await axe(page)).toEqual([]);
  await first(page).fill(PASSWORD);
  await second(page).fill('horse battery 98');
  await box(page).check();
  await save(page).click();
  await expect(page.getByText("The two passwords aren't the same.")).toBeVisible();
  await expect(second(page)).toBeFocused();
  await second(page).fill(PASSWORD);
  await box(page).uncheck();
  await save(page).click();
  await expect(page.getByText('Read the rules first, and then tick this box.')).toBeVisible();
  expect(joined).toEqual([]);
});

test('a password that the API refuses can be changed, and nothing else is lost', async ({ page }) => {
  await answers(page, 'invitation', ISAAC);
  const joined = await answers(
    page,
    'join',
    problem(422, 'LEAKED_PASSWORD'),
    problem(422, 'VALIDATION_FAILED', { password: ['At least one letter.'] }),
    problem(503, 'UNAVAILABLE'),
    JOINED,
  );
  await page.goto(`/join#${PROOF}`);
  await fill(page);
  await save(page).click();
  await expect(page.getByText('This password is known from a leak. Choose another one.')).toBeVisible();
  await expect(first(page)).toBeFocused();
  await save(page).click();
  await expect(page.getByText('At least one letter.')).toBeVisible();
  await save(page).click();
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await expect(first(page)).toHaveValue(PASSWORD);
  await expect(box(page)).toBeChecked();
  await save(page).click();
  await expect(title(page, 'Your password is saved')).toBeVisible();
  expect(joined).toHaveLength(4);
});

test('two taps send it once', async ({ page }) => {
  await answers(page, 'invitation', ISAAC);
  let answer = (): void => undefined;
  const wait = new Promise<void>((resolve) => (answer = resolve));
  let times = 0;
  await page.route('**/api/v1/staff/join', async (route) => {
    times += 1;
    await wait;
    await route.fulfill(JOINED);
  });
  await page.goto(`/join#${PROOF}`);
  await fill(page);
  await page.locator('form').evaluate((form: HTMLFormElement) => {
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect.poll(() => times).toBe(1);
  await second(page).press('Enter');
  answer();
  await expect(title(page, 'Your password is saved')).toBeVisible();
  expect(times).toBe(1);
});

test('a link that has ended says what to do, and shows nothing of anyone', async ({ page }) => {
  await answers(page, 'invitation', problem(410, 'INVITATION_ENDED'));
  await page.goto(`/join#${PROOF}`);
  await expect(ended(page)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
  await expect(page.locator('input')).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
});

test('half a link is as good as none', async ({ page }) => {
  await answers(page, 'invitation', problem(422, 'VALIDATION_FAILED', { proof: ['This may not be empty.'] }));
  await page.goto('/join');
  await expect(ended(page)).toBeVisible();
});

test('a link that ends while the page is open says so', async ({ page }) => {
  await answers(page, 'invitation', ISAAC);
  await answers(page, 'join', problem(410, 'INVITATION_ENDED'));
  await page.goto(`/join#${PROOF}`);
  await fill(page);
  await save(page).click();
  await expect(ended(page)).toBeVisible();
  await expect(page.locator('input')).toHaveCount(0);
});

test('an invitation that ends elsewhere goes from the page when someone comes back to it', async ({ page }) => {
  await answers(page, 'invitation', ISAAC, problem(410, 'INVITATION_ENDED'));
  await page.goto(`/join#${PROOF}`);
  await expect(title(page, 'Welcome, Isaac')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(ended(page)).toBeVisible();
  await expect(page.getByText('Isaac')).toHaveCount(0);
  await expect(page.locator('input')).toHaveCount(0);
});

test('the way back shows nothing of who was here before, also without internet', async ({ page }) => {
  await answers(page, 'invitation', ISAAC, { json: { name: 'Moses Okello', role: 'Sales rep' } });
  await page.goto(`/join#${PROOF}`);
  await expect(title(page, 'Welcome, Isaac')).toBeVisible();
  await page.evaluate(() => (window.location.hash = 'newer'));
  await expect(title(page, 'Welcome, Moses')).toBeVisible();
  await page.route('**/api/v1/staff/invitation', () => undefined); // Never an answer.
  await page.goBack();
  await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toBeVisible();
  await expect(page.getByText(/Isaac|Moses/)).toHaveCount(0);
});

test('a newer link in the same tab starts anew', async ({ page }) => {
  const looked = await answers(page, 'invitation', ISAAC, { json: { name: 'Moses Okello', role: 'Sales rep' } });
  await page.goto(`/join#${PROOF}`);
  await fill(page);
  await page.evaluate(() => (window.location.hash = 'newer'));
  await expect(title(page, 'Welcome, Moses')).toBeVisible();
  await expect(first(page)).toHaveValue('');
  await expect(box(page)).not.toBeChecked();
  expect(looked).toEqual([{ proof: PROOF }, { proof: 'newer' }]);
});

test('before the answer there is nothing to fill in, and without one it can be tried again', async ({ page }) => {
  let answer = (): void => undefined;
  const wait = new Promise<void>((resolve) => (answer = resolve));
  let times = 0;
  await page.route('**/api/v1/staff/invitation', async (route) => {
    times += 1;
    if (times === 1) await wait;
    await (times <= 3 ? route.abort() : route.fulfill(ISAAC));
  });
  await page.goto(`/join#${PROOF}`);
  await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toBeVisible();
  await expect(page.locator('input')).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  answer();
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible({ timeout: 10_000 }); // It tries twice more by itself first.
  expect(await axe(page)).toEqual([]);
  await again.click();
  await expect(title(page, 'Welcome, Isaac')).toBeVisible();
});

test('the rules for staff can be read by everyone who can use the page', async ({ page }) => {
  await page.goto('/rules-for-staff');
  await expect(title(page, 'Rules for staff')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await axe(page)).toEqual([]);
});
