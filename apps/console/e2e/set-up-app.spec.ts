// A main admin sets up the authenticator app the first time, before anything else.
import { expect, test, type Page } from '@playwright/test';

import { picture, scan } from './authenticator-app.ts';
import {
  ADMIN,
  TICKET,
  answers,
  axe,
  button,
  code,
  next,
  problem,
  signIn,
  signInAs,
  title,
} from './made-up-answers.ts';

const KEY = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const NEW_APP = {
  json: { address: `otpauth://totp/CredTeller:sarah%40example.com?secret=${KEY}&issuer=CredTeller`, secret: KEY },
};
const CODES = Array.from({ length: 8 }, (_, index) => `01ab-23cd-45ef-6789-0ab${String(index)}`);
const SIGNED_IN = { json: { next: 'signed_in', write_down: CODES } };

const appCode = (page: Page) => page.getByLabel('Code from your authenticator app');
const written = (page: Page) => page.getByRole('checkbox', { name: 'I have written them down' });

// For the page behind it, once they are in.
test.beforeEach(({ page }) => signInAs(page, ADMIN));

async function toThePicture(page: Page, address?: string): Promise<void> {
  await answers(page, 'sign-in', next('code'));
  await answers(page, 'sign-in/code', next('set_up_app'));
  await signIn(page, address);
  await code(page).fill('482193');
  await button(page, 'Sign in').click();
  await expect(title(page, 'Set up your authenticator app')).toBeVisible();
}

async function toTheCodes(page: Page, address?: string): Promise<void> {
  await answers(page, 'sign-in/app/new', NEW_APP);
  await answers(page, 'sign-in/app', SIGNED_IN);
  await toThePicture(page, address);
  await appCode(page).fill('482190');
  await button(page, 'Go on').click();
  await expect(title(page, 'Write these codes down')).toBeVisible();
}

test('a main admin scans the picture, proves it with a code, and writes the codes down', async ({ page }) => {
  const asked = await answers(page, 'sign-in/app/new', NEW_APP);
  const typed = await answers(page, 'sign-in/app', problem(422, 'WRONG_APP_CODE'), SIGNED_IN);
  const seen = await answers(page, 'me/app/codes/seen', { status: 204 });
  await toThePicture(page, '/sign-in?back=/users');
  await expect(page.getByText('A main admin signs in with a code from an app')).toBeFocused();
  expect(await scan(page)).toBe(NEW_APP.json.address);
  await expect(page.getByText('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP')).toBeVisible();
  expect(await axe(page)).toEqual([]);

  // They go to their app and come back.
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await appCode(page).fill('48219');
  await button(page, 'Go on').click();
  await expect(page.getByText('Type all 6 digits.')).toBeVisible();
  await appCode(page).fill('482190');
  await button(page, 'Go on').click();
  await expect(page.getByText('That code is wrong. Type the one that the app shows now.')).toBeVisible();
  await expect(picture(page)).toBeVisible();
  await appCode(page).fill('482191');
  await button(page, 'Go on').click();

  await expect(title(page, 'Write these codes down')).toBeVisible();
  await expect(page.getByText('Your app works now.')).toBeFocused();
  await expect(page.getByRole('listitem')).toHaveText(CODES);
  await expect(page.getByText('JBSW')).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await button(page, 'Go on').click();
  await expect(page.getByText('Write them down first, and then tick this box.')).toBeVisible();
  expect(seen).toEqual([]);
  await expect(written(page)).toHaveAccessibleDescription('Write them down first, and then tick this box.');
  await written(page).check();
  await button(page, 'Go on').click();
  await expect(page).toHaveURL('/users');
  expect(asked).toEqual([{ ticket: TICKET }]);
  expect(seen).toEqual([{ code: CODES[0] }]);
  expect(typed).toEqual(['482190', '482191'].map((each) => ({ code: each, ticket: TICKET })));
});

test('on a phone the app opens with a tap, because it can’t scan its own screen', async ({ page }, { project }) => {
  await answers(page, 'sign-in/app/new', NEW_APP);
  await toThePicture(page);
  await expect(picture(page)).toBeVisible();
  const open = page.getByRole('link', { name: 'My app is on this phone' });
  if (project.name.startsWith('phone')) await expect(open).toHaveAttribute('href', NEW_APP.json.address);
  else await expect(open).toHaveCount(0);
});

test('the codes stay until they are written down', async ({ page }) => {
  await page.clock.install();
  await toTheCodes(page);
  await page.clock.runFor(40 * 60_000);
  await expect(page.getByRole('listitem')).toHaveText(CODES);
  // Leaving asks first.
  const asks = page.waitForEvent('dialog');
  void page.evaluate(() => {
    window.location.reload();
  });
  const dialog = await asks;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
  await expect(page.getByRole('listitem')).toHaveText(CODES);
  const kept = await page.evaluate(() =>
    JSON.stringify([location.href, history.state, document.cookie, localStorage, sessionStorage]),
  );
  for (const secret of [KEY, TICKET, '01ab']) expect(kept).not.toContain(secret);
});

test('codes that stopped meanwhile are not taken for good ones', async ({ page }) => {
  await answers(page, 'me/app/codes/seen', problem(409, 'CONFLICT'));
  await toTheCodes(page);
  await written(page).check();
  await button(page, 'Go on').click();
  await expect(title(page, 'These codes stopped working')).toBeVisible();
  await expect(page.getByText('01ab')).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await button(page, 'Go on').click();
  await expect(page).toHaveURL('/');
});

test('the way back leads to the codes again, until they are written down', async ({ page }) => {
  await answers(page, 'invitation', problem(410, 'INVITATION_ENDED'));
  await answers(page, 'sign-in', next('set_up_app'));
  await answers(page, 'sign-in/app/new', NEW_APP);
  await answers(page, 'sign-in/app', SIGNED_IN);
  // As a new main admin comes here.
  await page.goto('/join#made-up_proof');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await page.waitForURL('/sign-in');
  await page.getByLabel('Email').fill('sarah@example.com');
  await page.getByLabel('Password', { exact: true }).fill('horse battery 99');
  await button(page, 'Continue').click();
  await appCode(page).fill('482190');
  await button(page, 'Go on').click();
  await expect(page.getByRole('listitem')).toHaveText(CODES);
  for (let times = 0; times < 3; times += 1) {
    await page.goBack();
    await expect(page.getByText('Write them down first, and then tick this box.')).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveText(CODES);
  }
  await written(page).check();
  await button(page, 'Go on').click();
  await expect(page).toHaveURL('/');
});

for (const how of ['before anyone saw them', 'twice at once']) {
  test(`going back ${how} doesn’t lose the codes`, async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.dismiss()); // "Stay on this page".
    await answers(page, 'invitation', problem(410, 'INVITATION_ENDED'));
    await answers(page, 'sign-in', next('set_up_app'));
    await answers(page, 'sign-in/app/new', NEW_APP);
    await answers(page, 'sign-in/app', SIGNED_IN);
    await page.goto('/join#made-up_proof');
    await page.getByRole('link', { name: 'Sign in' }).click();
    await page.waitForURL('/sign-in');
    await page.getByRole('link', { name: 'Forgot' }).click();
    await page.waitForURL('/forgot-password');
    await page.getByRole('link', { name: 'Sign in' }).click();
    await page.waitForURL('/sign-in');
    await page.getByLabel('Email').fill('sarah@example.com');
    await page.getByLabel('Password', { exact: true }).fill('horse battery 99');
    await button(page, 'Continue').click();
    await appCode(page).fill('482190');
    if (how === 'before anyone saw them')
      await page.evaluate(() => {
        new MutationObserver((_, observer) => {
          if (!document.querySelector('ol li')) return;
          observer.disconnect();
          window.history.back();
        }).observe(document.body, { childList: true, subtree: true });
      });
    await button(page, 'Go on').click();
    await expect(page.getByRole('listitem')).toHaveText(CODES);
    if (how === 'twice at once')
      await page.evaluate(() => {
        window.history.back();
        window.history.back();
      });
    await page.waitForTimeout(1000); // Long enough to have left.
    await expect(page.getByRole('listitem')).toHaveText(CODES);
    await expect(page).toHaveURL('/sign-in');
  });
}

test('a right code whose answer got lost doesn’t say that it took too long', async ({ page }) => {
  await answers(page, 'sign-in/app/new', NEW_APP);
  await toThePicture(page);
  await page.route('**/api/v1/staff/sign-in/app', (route) => route.abort());
  await appCode(page).fill('482190');
  await button(page, 'Go on').click();
  await expect(page.getByText('Check your internet.')).toBeVisible();
  await answers(page, 'sign-in/app', problem(410, 'CODE_ENDED'));
  await button(page, 'Go on').click();
  await expect(page.getByText('Your app may be set up already')).toBeVisible();
  await expect(page.getByText('That took too long')).toHaveCount(0);
  await expect(title(page, 'CredTeller staff')).toBeVisible();
});

test('no answer says so and can be asked again, and a step that ended begins with the password', async ({ page }) => {
  await page.clock.install();
  await answers(page, 'sign-in/app/new', problem(429, 'TOO_MANY_REQUESTS'), NEW_APP);
  await toThePicture(page);
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await expect(appCode(page)).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await button(page, 'Try again').click();
  await expect(picture(page)).toBeVisible();
  await page.clock.runFor(15 * 60_000 + 2000);
  await expect(page.getByText('That took too long')).toBeVisible();
  await expect(picture(page)).toHaveCount(0);

  await answers(page, 'sign-in/app/new', problem(410, 'CODE_ENDED'));
  await signIn(page);
  await code(page).fill('482193');
  await button(page, 'Sign in').click();
  await expect(page.getByText('That took too long')).toBeVisible();
  await expect(title(page, 'CredTeller staff')).toBeVisible();
});

test('after a forgotten password a new main admin sets up the app too', async ({ page }) => {
  await answers(page, 'forgot-password', next('code'));
  await answers(page, 'sign-in/code', next('new_password'));
  await answers(page, 'new-password', next('set_up_app'));
  await answers(page, 'sign-in/app/new', NEW_APP);
  await page.goto('/forgot-password');
  await page.getByLabel('Email').fill('sarah@example.com');
  await button(page, 'Send code').click();
  await code(page).fill('482193');
  await button(page, 'Continue').click();
  await page.getByLabel('New password').fill('horse battery 99');
  await page.getByLabel('Confirm password').fill('horse battery 99');
  await button(page, 'Save and sign in').click();
  await expect(picture(page)).toBeVisible();
});
