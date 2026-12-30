// How staff get in: the password, and then the code from the email or, for a main admin, from the authenticator app.
import { expect, test, type Page } from '@playwright/test';

import {
  ADMIN,
  EMAIL,
  PASSWORD,
  TICKET,
  answers,
  axe,
  button,
  code,
  next,
  password,
  problem,
  signIn,
  signInAs,
  title,
} from './made-up-answers.ts';

const appCode = (page: Page) => page.getByLabel('Code from your authenticator app');
const NEVER = 'Never give it to anyone, not even to someone from CredTeller.';

// For the page behind it, once they are in.
test.beforeEach(({ page }) => signInAs(page, ADMIN));

test('staff get in with the password and the code from the email, and go on where they were', async ({ page }) => {
  const asked = await answers(page, 'sign-in', next('code'));
  const typed = await answers(page, 'sign-in/code', problem(422, 'WRONG_CODE'), next('signed_in'));
  await page.goto('/sign-in?back=/lenders');
  await expect(title(page, 'CredTeller staff')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await signIn(page, '/sign-in?back=/lenders');
  await expect(title(page, 'Enter your code')).toBeVisible();
  await expect(page.getByText('We sent a 6-digit code to sar•••@example.com.')).toBeVisible();
  await expect(page.getByText(NEVER)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await code(page).fill('482190');
  await button(page, 'Sign in').click();
  await expect(page.getByText('That code is wrong')).toBeVisible();
  await code(page).fill('482193');
  await button(page, 'Sign in').click();
  await expect(page).toHaveURL('/lenders');
  expect(asked).toEqual([{ email: EMAIL, password: PASSWORD }]);
  expect(typed).toEqual([{ code: '482190' }, { code: '482193' }]);
});

test('nobody goes on without a password, and nothing is sent', async ({ page }) => {
  const asked = await answers(page, 'sign-in', next('code'));
  await page.goto('/sign-in');
  await button(page, 'Continue').click();
  await expect(page.getByText('Type your password.')).toBeVisible();
  await expect(page.getByText('Type your email address, such as name@example.com.')).toBeVisible();
  await page.getByLabel('Email').fill(EMAIL);
  await button(page, 'Continue').click();
  await expect(password(page)).toHaveAttribute('aria-invalid', 'true');
  expect(await axe(page)).toEqual([]);
  expect(asked).toEqual([]);
});

test('a wrong password says no more than that', async ({ page }) => {
  await answers(page, 'sign-in', problem(422, 'WRONG_PASSWORD'));
  await signIn(page);
  await expect(page.getByText('That email or password is wrong')).toBeVisible();
  await expect(title(page, 'CredTeller staff')).toBeVisible();
});

test('a main admin gets in with the app, and is never asked for an email', async ({ page }) => {
  await answers(page, 'sign-in', next('app'));
  const typed = await answers(page, 'sign-in/app', problem(422, 'WRONG_APP_CODE'), problem(503, 'UNAVAILABLE'), {
    json: { next: 'signed_in', write_down: [] },
  });
  await signIn(page, '/sign-in?back=/users');
  await expect(page.getByText('Open your authenticator app')).toBeVisible();
  await expect(page.getByText('Resend email')).toHaveCount(0);
  await expect(page.getByText('We sent')).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await appCode(page).fill('48219');
  await button(page, 'Sign in').click();
  await expect(page.getByText('Type all 6 digits.')).toBeVisible();
  await appCode(page).fill('482190');
  await button(page, 'Sign in').click();
  await expect(page.getByText('Type the one that the app shows now, or one that you wrote down.')).toBeVisible();
  await button(page, 'Sign in').click();
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await expect(appCode(page)).toHaveValue('482190');
  await button(page, 'Sign in').click();
  await expect(page).toHaveURL('/users');
  expect(typed).toEqual(Array(3).fill({ code: '482190', ticket: TICKET }));
});

test('who lost the phone types a code that they wrote down', async ({ page }) => {
  await answers(page, 'sign-in', next('app'));
  const typed = await answers(page, 'sign-in/app', { json: { next: 'signed_in', write_down: [] } });
  await signIn(page);
  await appCode(page).fill('482');
  await button(page, 'I lost my phone').click();
  const written = page.getByLabel('Code that you wrote down');
  await expect(written).toBeFocused();
  await expect(written).toHaveValue('');
  expect(await axe(page)).toEqual([]);
  await button(page, 'Sign in').click();
  await expect(page.getByText('Type the whole code: 5 groups of 4.')).toBeVisible();
  await written.fill('01ab-23cd-45ef-6789-0ab');
  await button(page, 'Sign in').click();
  await expect(page.getByText('Type the whole code: 5 groups of 4.')).toBeVisible();
  await button(page, 'Use my authenticator app instead').click();
  await expect(appCode(page)).toHaveValue('');
  await button(page, 'I lost my phone').click();
  await written.fill(' 01ab-23cd-45ef-6789-0abc ');
  await button(page, 'Sign in').click();
  await expect(page).toHaveURL('/');
  expect(typed).toEqual([{ code: '01ab23cd45ef67890abc', ticket: TICKET }]);
});

test('the step of the app ends after 15 minutes, and nothing that was typed stays', async ({ page }) => {
  await page.clock.install();
  await answers(page, 'sign-in', next('app'));
  await signIn(page);
  await appCode(page).fill('482');
  await page.clock.runFor(14 * 60_000);
  await expect(appCode(page)).toHaveValue('482');
  await page.clock.runFor(61_000);
  await expect(title(page, 'CredTeller staff')).toBeVisible();
  await expect(page.getByText('That took too long')).toBeVisible();
  await expect(page.getByText('Sign in again.')).toBeVisible();
  await expect(password(page)).toHaveValue('');
});

test('someone who goes back from the app types the password again', async ({ page }) => {
  const asked = await answers(page, 'sign-in', next('app'), next('code'));
  const ended = await answers(page, 'sign-in/forget', { status: 204 });
  await signIn(page);
  await expect(page.getByText('Open your authenticator app')).toBeVisible();
  await page.getByRole('button', { name: 'Change email' }).filter({ visible: true }).click();
  await expect(password(page)).toHaveValue('');
  await expect.poll(() => ended.length).toBe(1); // Nobody goes on from there with what the page had.
  await page.getByLabel('Email').fill('moses@example.com');
  await password(page).fill(PASSWORD);
  await button(page, 'Continue').click();
  await expect(page.getByText('We sent a 6-digit code to mos•••@example.com.')).toBeVisible();
  expect(asked).toHaveLength(2);
});

test('a forgotten password: the code, a new one of 12 characters, and for a main admin the app too', async ({
  page,
}) => {
  await answers(page, 'forgot-password', next('code'));
  await answers(page, 'sign-in/code', next('new_password'));
  const saved = await answers(page, 'new-password', next('app'));
  await page.goto('/sign-in?back=/users');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await page.waitForURL(/\/forgot-password/);
  await expect(title(page, 'Forgot your password?')).toBeVisible();
  await expect(page.getByText('Only owners')).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await page.getByLabel('Email').fill(EMAIL);
  await button(page, 'Send code').click();
  await code(page).fill('482193');
  await button(page, 'Continue').click();
  await page.getByLabel('New password').fill('elevenchar1');
  await page.getByLabel('Confirm password').fill('elevenchar1');
  await button(page, 'Save and sign in').click();
  await expect(page.getByText('At least 12 characters.')).toBeVisible();
  await page.getByLabel('New password').fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await button(page, 'Save and sign in').click();
  await expect(page.getByText('Open your authenticator app')).toBeVisible();
  expect(saved).toEqual([{ password: PASSWORD, ticket: TICKET }]);
});

test('the link in the email signs in after a tap, and never by itself', async ({ page }) => {
  const opened = await answers(page, 'sign-in/link', next('signed_in'));
  await page.goto('/sign-in/link#made-up_proof');
  await expect(title(page, 'Continue to CredTeller')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(opened).toEqual([]);
  await button(page, 'Continue').click();
  await expect(page).toHaveURL('/');
  expect(opened).toEqual([{ proof: 'made-up_proof' }]);
});

test('a main admin who opens a link, or asks for another email, still comes to the app', async ({ page }) => {
  await page.clock.install();
  await answers(page, 'sign-in/link', next('app'));
  await page.goto('/sign-in/link#made-up_proof');
  await button(page, 'Continue').click();
  await expect(appCode(page)).toBeVisible();
  await answers(page, 'sign-in', next('code'), next('app'));
  await signIn(page);
  await expect(code(page)).toBeVisible();
  await page.clock.runFor(46_000);
  await button(page, 'Resend email').click();
  await expect(appCode(page)).toBeVisible();
  await expect(page.getByText('We sent')).toHaveCount(0);
});

test('the address never leads to another site', async ({ page }) => {
  await answers(page, 'sign-in', next('app'));
  await answers(page, 'sign-in/app', { json: { next: 'signed_in', write_down: [] } });
  await signIn(page, '/sign-in?back=//example.com/lenders');
  await appCode(page).fill('482193');
  await button(page, 'Sign in').click();
  await expect(page).toHaveURL('/');
});

test('a page that the browser kept whole opens anew, without what was typed', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await password(page).fill(PASSWORD);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  await expect(page.locator('body')).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await expect(title(page, 'CredTeller staff')).toBeVisible();
  await expect(password(page)).toHaveValue('');
});
