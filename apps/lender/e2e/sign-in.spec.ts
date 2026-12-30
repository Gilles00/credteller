// The pages to sign in, with answers of the API that are made up here, in the shapes of the contract.
import { expect, test } from '@playwright/test';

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
  isPhone,
  next,
  problem,
  signInAs,
  title,
  toTheCode,
} from './made-up-answers.ts';

test('an owner signs in with a password and a code, and goes on where they were', async ({ page }) => {
  const asked = await answers(page, 'sign-in', next('code'));
  const typed = await answers(page, 'sign-in/code', next('signed_in'));
  await signInAs(page, OWNER);
  await page.goto('/sign-in?back=/loans');
  await page.evaluate(() => (document.documentElement.dataset.before = 'yes'));
  await expect(title(page, 'Sign in to CredTeller')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await page.getByLabel('Your email').fill(EMAIL);
  await page.getByLabel('Password').fill('horse battery 9');
  await page.getByLabel('Password').press('Enter');

  await expect(page.getByText(`Enter the 6-digit code we sent to ${EMAIL}, or tap the link`)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(code(page)).toBeFocused();
  expect(await axe(page)).toEqual([]);
  await code(page).pressSequentially('482193');
  await button(page, 'Sign in').click();
  await expect(page).toHaveURL('/loans');
  // The app was loaded anew, so nothing of before is in memory.
  await expect(page.locator('html[data-before]')).toHaveCount(0);
  expect(asked).toEqual([{ email: EMAIL, password: 'horse battery 9' }]);
  expect(typed).toEqual([{ code: '482193' }]);
});

test('without a password none is sent, and a code can be pasted as the email writes it', async ({ page, context }) => {
  const asked = await answers(page, 'sign-in', next('code'));
  const typed = await answers(page, 'sign-in/code', next('signed_in'));
  await signInAs(page, OWNER);
  await toTheCode(page);
  expect(asked).toEqual([{ email: EMAIL }]);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => navigator.clipboard.writeText('482 193'));
  await code(page).press('ControlOrMeta+v');
  await expect(code(page)).toHaveValue('482193');
  await code(page).press('Enter');
  await expect(page).toHaveURL('/');
  expect(typed).toEqual([{ code: '482193' }]);
});

test('two taps at once send one request', async ({ page }) => {
  const asked = await answers(page, 'sign-in', next('code'));
  const typed = await answers(page, 'sign-in/code', problem(422, 'WRONG_CODE'));
  await page.goto('/sign-in');
  await page.getByLabel('Your email').fill(EMAIL);
  const twice = (name: string) =>
    button(page, name).evaluate((element: HTMLButtonElement) => {
      element.click();
      element.click();
    });
  await twice('Continue');
  await code(page).fill('482193');
  await twice('Sign in');
  await expect(page.getByText('That code is wrong.')).toBeVisible();
  expect([asked.length, typed.length]).toEqual([1, 1]);
});

test('while an email is on its way nothing else can be asked', async ({ page }) => {
  await page.clock.install();
  let asked = 0;
  let answer = (): void => undefined;
  await page.route('**/api/v1/sign-in', async (route) => {
    asked += 1;
    await new Promise<void>((resolve) => (answer = resolve));
    await route.fulfill(next('code'));
  });
  await page.goto('/sign-in');
  await page.getByLabel('Your email').fill(EMAIL);
  await button(page, 'Continue').click();
  await expect(page.getByLabel('Your email')).not.toBeEditable();
  await expect(page.getByLabel('Password')).not.toBeEditable();
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(title(page, 'Sign in to CredTeller')).toBeVisible();
  answer();
  await expect(title(page, 'Enter your sign-in code')).toBeVisible();
  await page.clock.runFor(46_000);
  await button(page, 'Resend email').click();
  await expect.poll(() => asked).toBe(2);
  await changeEmail(page).click();
  await expect(title(page, 'Enter your sign-in code')).toBeVisible();
  answer();
  await expect(page.getByText(/Resend email in 0:4\d/)).toBeVisible();
  await changeEmail(page).click();
  await expect(title(page, 'Sign in to CredTeller')).toBeVisible();
  expect(asked).toBe(2);
});

test('the password is kept in this page only, and no longer than another email could need it', async ({ page }) => {
  await page.clock.install();
  await answers(page, 'sign-in', next('code'));
  const both = [
    { id: KATO, name: 'Kato Quick Loans' },
    { id: NTINDA, name: 'Ntinda Small Loans' },
  ];
  await answers(page, 'sign-in/code', next('choose', both));
  const password = page.getByLabel('Password');
  await page.goto('/sign-in');
  // Without a name, a form that is sent before the page is ready has nothing to put in the address.
  expect(await page.locator('input[name]').count()).toBe(0);
  await toTheCode(page, 'horse battery 9');
  const kept = await page.evaluate(() =>
    JSON.stringify([location.href, history.state, document.cookie, localStorage, sessionStorage]),
  );
  expect(kept).not.toContain('horse');

  await changeEmail(page).click();
  await expect(password).toHaveValue('');

  await toTheCode(page, 'horse battery 9');
  await code(page).fill('482193');
  await button(page, 'Sign in').click();
  await expect(title(page, 'Choose a business')).toBeVisible();
  await changeEmail(page).click();
  await expect(password).toHaveValue('');
  // That code is used, so "too soon" for another one can't open its page again.
  await answers(page, 'sign-in', problem(429, 'TOO_MANY_REQUESTS', 30), next('code'));
  await button(page, 'Continue').click();
  await expect(page.getByText(/Try again in 0:(30|2\d)/)).toBeVisible();

  await toTheCode(page, 'horse battery 9');
  await page.clock.runFor(14 * 60_000);
  await expect(title(page, 'Enter your sign-in code')).toBeVisible();
  await page.clock.runFor(61_000);
  await expect(page.getByText('That code has ended')).toBeVisible();
  await expect(password).toHaveValue('');
});

test('the password goes 15 minutes after it was typed, also when another email was asked for or nothing was sent', async ({
  page,
}) => {
  await page.clock.install();
  await answers(page, 'sign-in', next('code'));
  await toTheCode(page, 'horse battery 9');
  await page.clock.runFor(14 * 60_000);
  await button(page, 'Resend email').click();
  await expect(page.getByText(/Resend email in 0:4\d/)).toBeVisible();
  await page.clock.runFor(61_000);
  await expect(title(page, 'Sign in to CredTeller')).toBeVisible();
  const password = page.getByLabel('Password');
  await expect(password).toHaveValue('');
  await password.fill('horse battery 9');
  await page.clock.runFor(14 * 60_000);
  await expect(password).toHaveValue('horse battery 9');
  await page.clock.runFor(61_000);
  await expect(password).toHaveValue('');
  await expect(page.getByLabel('Your email')).toHaveValue(EMAIL);
});

test('a wrong code says so at the code, and the next digit begins a new one', async ({ page }) => {
  await answers(page, 'sign-in', next('code'));
  const typed = await answers(page, 'sign-in/code', problem(422, 'WRONG_CODE'), problem(410, 'CODE_ENDED'));
  await toTheCode(page);
  await code(page).fill('48');
  await button(page, 'Sign in').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Type all 6 digits.' })).toBeVisible();
  expect(typed).toEqual([]);
  await code(page).fill('482197');
  await button(page, 'Sign in').click();
  await expect(page.getByText('That code is wrong. Check the email and try again.')).toBeVisible();
  await expect(code(page)).toHaveAttribute('aria-invalid', 'true');
  expect(await axe(page)).toEqual([]);
  await code(page).press('5');
  await expect(code(page)).toHaveValue('5');
  await expect(page.getByText('That code is wrong.')).toHaveCount(0);
  await code(page).fill('582193');
  await button(page, 'Sign in').click();
  await expect(page.getByText('That code has ended. Ask for a new one, and use it in this browser.')).toBeVisible();
});

test('another email comes after 45 seconds, with the password again, and too soon leaves the page open', async ({
  page,
}) => {
  await page.clock.install();
  const asked = await answers(page, 'sign-in', next('code'), problem(429, 'TOO_MANY_REQUESTS', 40), next('code'));
  await toTheCode(page, 'horse battery 9');
  await expect(page.getByText(/Resend email in 0:4\d/)).toBeVisible();
  await expect(button(page, 'Resend email')).toHaveCount(0);
  await page.clock.runFor(46_000);
  await code(page).fill('48');
  await button(page, 'Resend email').click();
  await expect(page.getByText(/Resend email in 0:(40|3\d)/)).toBeVisible();
  await expect(code(page)).toHaveValue('48');
  await page.clock.runFor(41_000);
  await button(page, 'Resend email').click();
  await expect(page.getByText(/Resend email in 0:4\d/)).toBeVisible();
  await expect(code(page)).toHaveValue('');
  expect(asked).toEqual(Array(3).fill({ email: EMAIL, password: 'horse battery 9' }));
});

test('too many emails in an hour says so, and until when, and the code can still be typed', async ({ page }) => {
  await page.clock.install();
  await answers(page, 'sign-in', next('code'), problem(429, 'TOO_MANY_REQUESTS', 3000));
  await toTheCode(page);
  await page.clock.runFor(46_000);
  await code(page).fill('48');
  await button(page, 'Resend email').click();
  await expect(page.getByText(/Try again in (50:00|49:5\d)\./)).toBeVisible();
  await expect(code(page)).toHaveValue('48');
  await expect(button(page, 'Resend email')).toBeVisible();
});

test('back for another email, and the same one again opens the code that was sent', async ({ page }) => {
  await answers(page, 'sign-in', next('code'), problem(429, 'TOO_MANY_REQUESTS', 30));
  await toTheCode(page);
  await changeEmail(page).click();
  await expect(page.getByLabel('Your email')).toHaveValue(EMAIL);
  await page.getByLabel('Your email').fill('someone@example.com');
  await button(page, 'Continue').click();
  await expect(page.getByText('That was too soon')).toBeVisible();
  await expect(page.getByText(/Try again in 0:(30|2\d)\./)).toBeVisible();
  await page.getByLabel('Your email').fill(EMAIL);
  await button(page, 'Continue').click();
  await expect(title(page, 'Enter your sign-in code')).toBeVisible();
  await expect(page.getByText(/Resend email in 0:(30|2\d)/)).toBeVisible();
});

test('an owner who left the password out first isn’t told that an email came', async ({ page }) => {
  await answers(page, 'sign-in', next('code'), problem(429, 'TOO_MANY_REQUESTS', 30));
  await toTheCode(page);
  await changeEmail(page).click();
  await page.getByLabel('Password').fill('horse battery 9');
  await button(page, 'Continue').click();
  await expect(page.getByText(/Try again in 0:(30|2\d)/)).toBeVisible();
  await expect(title(page, 'Sign in to CredTeller')).toBeVisible();
});

test('an answer that doesn’t say how long to wait still has words', async ({ page }) => {
  await answers(page, 'sign-in', { status: 429, body: 'Too many requests' }, next('code'));
  await answers(page, 'sign-in/code', { status: 429, body: 'Too many requests' });
  await page.goto('/sign-in');
  await page.getByLabel('Your email').fill(EMAIL);
  await button(page, 'Continue').click();
  await expect(page.getByText('Wait a little and try again.')).toBeVisible();
  await button(page, 'Continue').click();
  await code(page).fill('482193');
  await button(page, 'Sign in').click();
  await expect(page.getByText('Wait a little and try again.')).toBeVisible();
});

test('what goes wrong has words, and nothing that was typed is lost', async ({ page }) => {
  await page.clock.install();
  const asked = await answers(page, 'sign-in', problem(422, 'WRONG_PASSWORD'), problem(429, 'LOCKED', 845));
  await page.goto('/sign-in');
  await button(page, 'Continue').click();
  await expect(page.getByText('Type your email address, such as name@example.com.')).toBeVisible();
  expect(asked).toEqual([]);
  await page.getByLabel('Your email').fill(EMAIL);
  await page.getByLabel('Password').fill('wrong');
  await button(page, 'Continue').click();
  const alert = page.getByRole('main').getByRole('alert');
  await expect(alert).toContainText('That email or password is wrong');
  await expect(page.getByLabel('Password')).toHaveValue('wrong');
  await button(page, 'Continue').click();
  await expect(alert).toContainText('Too many wrong tries');
  await expect(alert).toContainText(/Try again in 14:0\d\./);
  expect(await axe(page)).toEqual([]);
  await page.clock.runFor(846_000);
  await expect(alert).toHaveCount(0);
  await page.unroute('**/api/v1/sign-in');
  await page.route('**/api/v1/sign-in', (route) => route.abort());
  await button(page, 'Continue').click();
  await expect(alert).toContainText("CredTeller didn't answer");
});

test('who works at two businesses chooses one', async ({ page }) => {
  await answers(page, 'sign-in', next('code'));
  const both = [
    { id: KATO, name: 'Kato Quick Loans' },
    { id: NTINDA, name: 'Ntinda Small Loans' },
  ];
  await answers(page, 'sign-in/code', next('choose', both));
  const chosen = await answers(page, 'sign-in/business', problem(503, 'UNAVAILABLE'), next('signed_in'));
  await signInAs(page, OWNER);
  await toTheCode(page);
  await code(page).fill('482193');
  await button(page, 'Sign in').click();
  await expect(title(page, 'Choose a business')).toBeVisible();
  await button(page, 'Continue').click();
  await expect(page.getByText('Choose one.')).toBeVisible();
  await page.getByRole('radio', { name: 'Ntinda Small Loans' }).check();
  expect(await axe(page)).toEqual([]);
  await button(page, 'Continue').click();
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await button(page, 'Continue').click();
  await expect(page).toHaveURL('/');
  const body = { id: NTINDA, ticket: TICKET };
  expect(chosen).toEqual([body, body]);
});

test('choosing a business ends 15 minutes after the code', async ({ page }) => {
  await page.clock.install();
  await answers(page, 'sign-in', next('code'));
  await answers(page, 'sign-in/code', next('choose', [{ id: NTINDA, name: 'Ntinda Small Loans' }]));
  await toTheCode(page);
  await code(page).fill('482193');
  await button(page, 'Sign in').click();
  await page.clock.runFor(14 * 60_000);
  await expect(title(page, 'Choose a business')).toBeVisible();
  await page.clock.runFor(61_000);
  await expect(page.getByText('That code has ended')).toBeVisible();
  await expect(page.getByLabel('Your email')).toBeVisible();
});

test('the address never leads to another site', async ({ page }) => {
  await answers(page, 'sign-in', next('code'));
  await answers(page, 'sign-in/code', next('signed_in'));
  await signInAs(page, OWNER);
  await page.goto('/sign-in?back=/x/..//evil.example');
  await page.getByLabel('Your email').fill(EMAIL);
  await button(page, 'Continue').click();
  await code(page).fill('482193');
  await button(page, 'Sign in').click();
  await expect(page).toHaveURL('/');
});

test('the pages to sign in: nothing is wider than a small phone, and every target is at least 44 px', async ({
  page,
}) => {
  await answers(page, 'sign-in', next('code'));
  if (isPhone(page)) await page.setViewportSize({ width: 320, height: 640 });
  const small = (): Promise<unknown> =>
    page.evaluate(() =>
      [...document.querySelectorAll('a, button, input')]
        .map((element) => ({ box: element.getBoundingClientRect(), name: element.ariaLabel ?? element.textContent }))
        .filter(({ box }) => box.width > 0 && (box.width < 44 || box.height < 44))
        .map(({ box, name }) => `${String(box.width)}x${String(box.height)} ${name}`),
    );
  const wider = (): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await page.goto('/sign-in');
  expect(await small()).toEqual([]);
  expect(await wider()).toBeLessThanOrEqual(0);
  await page.getByLabel('Your email').fill(`${'a'.repeat(60)}@example.com`);
  await button(page, 'Continue').click();
  await expect(title(page, 'Enter your sign-in code')).toBeVisible();
  expect(await small()).toEqual([]);
  expect(await wider()).toBeLessThanOrEqual(0);
  await button(page, "I can't get my codes").click();
  await expect(page.getByText('Call CredTeller.')).toBeVisible();

  await answers(page, 'sign-in/link', problem(410, 'CODE_ENDED'), next('new_password'));
  for (const address of ['/forgot-password', '/sign-in/link#abc']) {
    await page.goto(address);
    expect(await small(), address).toEqual([]);
    expect(await wider(), address).toBeLessThanOrEqual(0);
  }
  await button(page, 'Continue').click();
  await expect(page.getByText("That link doesn't work")).toBeVisible();
  expect(await wider()).toBeLessThanOrEqual(0);
  await page.reload();
  await button(page, 'Continue').click();
  await expect(title(page, 'Set a new password')).toBeVisible();
  expect(await small()).toEqual([]);
  expect(await wider()).toBeLessThanOrEqual(0);
});
