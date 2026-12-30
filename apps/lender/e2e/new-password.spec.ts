// A forgotten password, and the link in an email with a code.
import { expect, test, type Page } from '@playwright/test';

import {
  EMAIL,
  KATO,
  NTINDA,
  OWNER,
  TICKET,
  answers,
  axe,
  button,
  changeEmail,
  code,
  next,
  problem,
  signInAs,
  title,
} from './made-up-answers.ts';

const first = (page: Page) => page.getByLabel('New password');
const second = (page: Page) => page.getByLabel('Confirm password');
const save = (page: Page) => button(page, 'Save and sign in');

async function toTheNewPassword(page: Page, address = '/forgot-password'): Promise<void> {
  await answers(page, 'forgot-password', next('code'));
  await answers(page, 'sign-in/code', next('new_password'));
  await page.goto(address);
  await page.getByLabel('Your email').fill(EMAIL);
  await button(page, 'Send code').click();
  await code(page).fill('482193');
  await button(page, 'Continue').click();
  await expect(title(page, 'Set a new password')).toBeVisible();
}

test('an owner who forgot the password sets a new one, and goes on where they were', async ({ page }) => {
  const asked = await answers(page, 'forgot-password', next('code'));
  const typed = await answers(page, 'sign-in/code', next('new_password'));
  const saved = await answers(page, 'new-password', next('signed_in'));
  await signInAs(page, OWNER);
  await page.goto('/sign-in?back=/loans?late=yes');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await page.waitForURL(/\/forgot-password/);
  await expect(title(page, 'Forgot your password?')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' }).filter({ visible: true })).toHaveAttribute(
    'href',
    '/sign-in?back=%2Floans%3Flate%3Dyes',
  );
  expect(await axe(page)).toEqual([]);
  await page.getByLabel('Your email').fill(EMAIL);
  await button(page, 'Send code').click();
  await expect(title(page, 'Enter the reset code')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await code(page).fill('482193');
  await button(page, 'Continue').click();
  await expect(title(page, 'Set a new password')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  expect(await axe(page)).toEqual([]);
  await first(page).fill('horse battery 9');
  await second(page).fill('horse battery 9');
  await second(page).press('Enter');
  await expect(page).toHaveURL('/loans?late=yes');
  expect([asked, typed, saved]).toEqual([
    [{ email: EMAIL }],
    [{ code: '482193' }],
    [{ password: 'horse battery 9', ticket: TICKET }],
  ]);
});

test('a password that is too easy, not the same, or known from a leak isn’t saved', async ({ page }) => {
  await toTheNewPassword(page);
  const saved = await answers(page, 'new-password', problem(422, 'LEAKED_PASSWORD'));
  const rule = (words: string) => page.getByRole('listitem').filter({ hasText: words });
  await expect(rule('At least one letter')).not.toContainText('yes');
  await first(page).fill('horses');
  await expect(rule('At least one letter')).toContainText('yes');
  await save(page).click();
  await expect(page.getByText('At least 8 characters. At least one number.')).toBeVisible();
  await expect(first(page)).toHaveAttribute('aria-invalid', 'true');
  expect(await axe(page)).toEqual([]);
  await first(page).fill('horse battery 9');
  await second(page).fill('horse battery 8');
  await save(page).click();
  await expect(page.getByText("The two passwords aren't the same.")).toBeVisible();
  expect(saved).toEqual([]);
  await second(page).fill('horse battery 9');
  await save(page).click();
  await expect(page.getByText('This password is known from a leak. Choose another one.')).toBeVisible();
  await expect(title(page, 'Set a new password')).toBeVisible();
});

test('who took too long for the new password starts again, and is told why', async ({ page }) => {
  await toTheNewPassword(page);
  await answers(page, 'new-password', problem(503, 'UNAVAILABLE'), problem(410, 'CODE_ENDED'));
  await first(page).fill('horse battery 9');
  await second(page).fill('horse battery 9');
  await save(page).click();
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await expect(first(page)).toHaveValue('horse battery 9');
  await save(page).click();
  await expect(title(page, 'Forgot your password?')).toBeVisible();
  await expect(page.getByText('That code has ended')).toBeVisible();
});

test('what was typed is gone after 15 minutes, and also from the page of a link', async ({ page }) => {
  await page.clock.install();
  await toTheNewPassword(page);
  await first(page).fill('horse battery 9');
  await page.clock.runFor(14 * 60_000);
  await expect(first(page)).toHaveValue('horse battery 9');
  await page.clock.runFor(61_000);
  await expect(title(page, 'Forgot your password?')).toBeVisible();
  await expect(page.getByText('That code has ended')).toBeVisible();

  await answers(page, 'sign-in/link', next('new_password'));
  await page.goto('/sign-in/link#abc');
  await button(page, 'Continue').click();
  await expect(title(page, 'Set a new password')).toBeVisible();
  await page.clock.runFor(15 * 60_000 + 1000);
  // The link did work, so it isn't the link that is wrong.
  await expect(page.getByText('That code has ended')).toBeVisible();
  await expect(page.getByText("That link doesn't work")).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
});

test('back from a new password opens the start, and the code that was used is no use any more', async ({ page }) => {
  const ended = await answers(page, 'sign-in/forget', { status: 204 });
  await toTheNewPassword(page);
  await first(page).fill('horse battery 9');
  await changeEmail(page).click();
  await expect(title(page, 'Forgot your password?')).toBeVisible();
  await expect.poll(() => ended.length).toBe(1);
  // So "too soon" for another one can't open its page again.
  await answers(page, 'forgot-password', problem(429, 'TOO_MANY_REQUESTS', 30), next('code'));
  await button(page, 'Send code').click();
  await expect(page.getByText(/Try again in 0:(30|2\d)/)).toBeVisible();
  await button(page, 'Send code').click();
  await code(page).fill('482193');
  await button(page, 'Continue').click();
  await expect(first(page)).toHaveValue('');
});

test('a page that the browser kept whole opens anew, without what was typed', async ({ page }) => {
  await toTheNewPassword(page);
  await first(page).fill('horse battery 9');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  await expect(page.locator('body')).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await expect(title(page, 'Forgot your password?')).toBeVisible();
  await expect(page.getByLabel('Your email')).toHaveValue('');
});

test('the 15 minutes don’t end while the password is being saved', async ({ page }) => {
  await page.clock.install();
  await signInAs(page, OWNER);
  await toTheNewPassword(page);
  let answer = (): void => undefined;
  await page.route('**/api/v1/new-password', async (route) => {
    await new Promise<void>((resolve) => (answer = resolve));
    await route.fulfill(next('signed_in'));
  });
  await first(page).fill('horse battery 9');
  await second(page).fill('horse battery 9');
  await page.clock.runFor(14 * 60_000 + 50_000);
  await save(page).click();
  await page.clock.runFor(15_000);
  await expect(title(page, 'Set a new password')).toBeVisible();
  answer();
  await expect(page).toHaveURL('/');
});

test('while a reset code is on its way nothing leads to the other page', async ({ page }) => {
  let answer = (): void => undefined;
  await page.route('**/api/v1/forgot-password', async (route) => {
    await new Promise<void>((resolve) => (answer = resolve));
    await route.fulfill(next('code'));
  });
  await page.goto('/forgot-password');
  await page.getByLabel('Your email').fill(EMAIL);
  await button(page, 'Send code').click();
  await expect(page.getByLabel('Your email')).not.toBeEditable();
  await page.getByRole('link', { name: 'Sign in' }).filter({ visible: true }).click();
  await expect(title(page, 'Forgot your password?')).toBeVisible();
  answer();
  await expect(title(page, 'Enter the reset code')).toBeVisible();
});

test('two taps save a new password once', async ({ page }) => {
  await toTheNewPassword(page);
  const saved = await answers(page, 'new-password', problem(503, 'UNAVAILABLE'));
  await first(page).fill('horse battery 9');
  await second(page).fill('horse battery 9');
  await save(page).evaluate((element: HTMLButtonElement) => {
    element.click();
    element.click();
  });
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  expect(saved).toHaveLength(1);
});

test('the page of a link sends nothing before a tap, and then only what stands after the #', async ({ page }) => {
  const opened = await answers(page, 'sign-in/link', next('signed_in'));
  await signInAs(page, OWNER);
  const addresses: string[] = [];
  page.on('request', (request) => addresses.push(request.url() + (request.headers().referer ?? '')));
  await page.goto('/sign-in/link#abc_DEF-123');
  await expect(title(page, 'Continue to CredTeller')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.waitForLoadState('networkidle');
  expect(opened).toEqual([]);
  await button(page, 'Continue').click();
  await expect(page).toHaveURL('/');
  expect(opened).toEqual([{ proof: 'abc_DEF-123' }]);
  expect(addresses.filter((address) => address.includes('abc_DEF'))).toEqual([]);
});

test('a link for a new password goes on to it, and one for two businesses to the choice', async ({ page }) => {
  const both = [
    { id: KATO, name: 'Kato Quick Loans' },
    { id: NTINDA, name: 'Ntinda Small Loans' },
  ];
  await answers(page, 'sign-in/link', next('new_password'), next('choose', both));
  await page.goto('/sign-in/link#abc');
  await button(page, 'Continue').click();
  await expect(title(page, 'Set a new password')).toBeVisible();
  await page.goto('/sign-in/link?again#abc');
  await button(page, 'Continue').click();
  await expect(title(page, 'Choose a business')).toBeVisible();
  let end = (): void => undefined;
  await page.route('**/api/v1/sign-in/forget', async (route) => {
    await new Promise<void>((resolve) => (end = resolve));
    await route.fulfill({ status: 204 });
  });
  await changeEmail(page).click();
  // It takes the cookie of this step, so the next one waits for it.
  await expect(title(page, 'Continue to CredTeller')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/sign-in\/link/);
  await page.evaluate(() => (document.documentElement.dataset.before = 'yes'));
  end();
  await expect(title(page, 'Sign in to CredTeller')).toBeVisible();
  await expect(page.locator('html[data-before]')).toHaveCount(0); // Loaded anew.
});

test('a link that is used, too old, half, or opened in another browser says what to do', async ({ page }) => {
  await answers(
    page,
    'sign-in/link',
    {
      ...problem(422, 'VALIDATION_FAILED'),
      body: JSON.stringify({ title: 'x', status: 422, code: 'VALIDATION_FAILED', fields: { proof: ['x'] } }),
    },
    problem(410, 'CODE_ENDED'),
  );
  for (const address of ['/sign-in/link', '/sign-in/link?again#abc']) {
    await page.goto(address);
    await button(page, 'Continue').click();
    await expect(page.getByText("That link doesn't work")).toBeVisible();
    await expect(page.getByText('only in the browser where you asked for it')).toBeVisible();
  }
  expect(await axe(page)).toEqual([]);
  // A newer one in the same tab can be tried again.
  await page.evaluate(() => (location.hash = '#def'));
  await expect(page.getByText("That link doesn't work")).toHaveCount(0);
  await button(page, 'Continue').click();
  await expect(page.getByText("That link doesn't work")).toBeVisible();
  await page.evaluate(() => (document.documentElement.dataset.before = 'yes'));
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(title(page, 'Sign in to CredTeller')).toBeVisible();
  await expect(page.locator('html[data-before]')).toHaveCount(0); // Loaded anew.
});
