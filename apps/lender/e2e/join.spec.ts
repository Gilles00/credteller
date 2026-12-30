// The link in the email to someone whom an owner added.
import { expect, test, type Page } from '@playwright/test';

import type { Invitation } from '@credteller/api-client';

import { OWNER, answers, axe, button, code, isPhone, next, problem, signInAs, title } from './made-up-answers.ts';

const PROOF = 'made-up_proof';
const PATIENCE: Invitation = {
  name: 'Patience Atuhaire',
  email: 'patience@example.com',
  business: 'Kato Quick Loans',
  role: 'Cashier',
  branches: ['Mbarara'],
  added_by: 'Brian Kato',
};
const ended = (page: Page) => page.getByText("This invitation doesn't work any more");

test('who was invited sees what for, asks for the code, and is in', async ({ page }) => {
  const looked = await answers(page, 'invitation', { json: PATIENCE });
  const sent = await answers(page, 'invitation/code', { json: { wait: 45 } });
  const typed = await answers(page, 'sign-in/code', problem(422, 'WRONG_CODE'), next('signed_in'));
  const told: string[] = [];
  page.on('request', (request) => told.push(JSON.stringify([request.url().split('#')[0], request.headers()])));
  await page.goto(`/join#${PROOF}`);
  await expect(title(page, 'Join Kato Quick Loans')).toBeVisible();
  for (const words of ['Patience Atuhaire', 'Cashier', 'Mbarara', 'Brian Kato']) {
    await expect(page.getByRole('definition').filter({ hasText: words })).toBeVisible();
  }
  await expect(page.getByText("Don't share your code.")).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  expect(await axe(page)).toEqual([]);
  expect(sent, 'opening the link sends nothing').toEqual([]);
  await button(page, 'Send code').click();
  await expect(code(page)).toBeFocused();
  await expect(page.getByText('Enter the 6-digit code we sent to patience@example.com.')).toBeVisible();
  await expect(page.getByText(/Resend code in 0:4\d/)).toBeVisible();
  if (isPhone(page)) await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(await axe(page)).toEqual([]);
  await button(page, 'Join').click();
  await expect(page.getByText('Type all 6 digits.')).toBeVisible();
  await code(page).fill('111111');
  await button(page, 'Join').click();
  await expect(code(page)).toHaveAttribute('aria-invalid', 'true');
  await signInAs(page, OWNER);
  await code(page).fill('482913');
  await code(page).press('Enter');
  await expect(page).toHaveURL('/');
  expect([looked[0], sent, typed]).toEqual([
    { proof: PROOF },
    [{ proof: PROOF }],
    [{ code: '111111' }, { code: '482913' }],
  ]);
  expect(told.filter((one) => one.includes(PROOF))).toEqual([]);
});

test('another code can be asked for after a while', async ({ page }) => {
  await page.clock.install();
  await answers(page, 'invitation', { json: { ...PATIENCE, branches: null } });
  const sent = await answers(page, 'invitation/code', { json: { wait: 45 } });
  await page.goto(`/join#${PROOF}`);
  await expect(page.getByText('All branches')).toBeVisible();
  await button(page, 'Send code').click();
  await expect(page.getByText(/Resend code in/)).toBeVisible();
  await page.clock.runFor(46_000);
  await button(page, 'Resend code').click();
  await expect.poll(() => sent.length).toBe(2);
});

test('a link that ended says so and shows a way on', async ({ page }) => {
  await answers(page, 'invitation', problem(410, 'INVITATION_ENDED'));
  await page.goto(`/join#${PROOF}`);
  await expect(ended(page)).toBeVisible();
  await expect(page.getByText('ask the person who invited you to send it again')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
  await expect(page.getByText('Patience')).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
});

test('so does one that is cancelled before the code is asked for', async ({ page }) => {
  await answers(page, 'invitation', { json: PATIENCE });
  await answers(page, 'invitation/code', problem(410, 'INVITATION_ENDED'));
  await page.goto(`/join#${PROOF}`);
  await button(page, 'Send code').click();
  await expect(ended(page)).toBeVisible();
});

test('without internet it can be tried again', async ({ page }) => {
  let on = false;
  await page.route('**/api/v1/invitation', (route) => (on ? route.fulfill({ json: PATIENCE }) : route.abort()));
  await page.goto(`/join#${PROOF}`);
  await expect(button(page, 'Try again')).toBeVisible({ timeout: 10_000 });
  on = true;
  await button(page, 'Try again').click();
  await expect(title(page, 'Join Kato Quick Loans')).toBeVisible();
});
