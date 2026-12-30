// Nobody sees anything of the app before the API said who they are.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page, type Route } from '@playwright/test';

import { PAGES } from '../app/pages.ts';
import { CASHIER, OWNER, answers, axe, hasSession, isPhone, problem, signInAs, title } from './made-up-answers.ts';

const ADDRESSES = Object.values(PAGES).map(({ href }) => href);
const from = (address: string): string =>
  address === '/' ? '/sign-in' : `/sign-in?back=${encodeURIComponent(address)}`;

/** Nothing of a menu or a person, in what the app itself sends. */
function holdsNothing(html: string): void {
  for (const { href, label } of Object.values(PAGES)) {
    if (href !== '/') expect(html, href).not.toContain(`href="${href}"`);
    expect(html, label).not.toContain(`>${label}</a>`);
  }
  for (const word of [OWNER.name, OWNER.business, CASHIER.name, 'Mbarara']) expect(html).not.toContain(word);
}

test('without a session every page leads to the sign-in page, and holds nothing', async ({ request }) => {
  expect(ADDRESSES.length).toBeGreaterThan(14);
  for (const address of ADDRESSES) {
    const answer = await request.get(address, { maxRedirects: 0 });
    expect([answer.status(), answer.headers().location], address).toEqual([307, from(address)]);
    holdsNothing(await answer.text());
  }
  const answer = await request.get('/loans?late=yes&branch=a%26b&branch=c', { maxRedirects: 0 });
  expect(answer.headers().location).toBe(from('/loans?late=yes&branch=a%26b&branch=c'));
});

test('a page with a folder of its own asks for a session too', () => {
  const pages = readdirSync('app', { recursive: true, encoding: 'utf8' }).filter(
    (name) => path.basename(name) === 'page.tsx' && !/^(sign-in|forgot-password|join)\//.test(name),
  );
  expect(pages).toContain('[[...path]]/page.tsx');
  for (const page of pages) expect(readFileSync(path.join('app', page), 'utf8'), page).toContain('await onlySignedIn(');
});

test('with a session that ended every page holds nothing, and leads there too', async ({ page }) => {
  await hasSession(page);
  await answers(page, 'me', problem(401, 'NOT_SIGNED_IN'));
  for (const address of ADDRESSES) {
    const answer = await page.goto(address);
    expect(answer?.status(), address).toBe(200);
    holdsNothing((await answer?.text()) ?? '');
    await expect(page).toHaveURL(from(address));
    await expect(title(page, 'Sign in to CredTeller')).toBeVisible();
  }
});

test('a session that ends while the app is open leads there with the next tap, and back', async ({ page }) => {
  await signInAs(page, OWNER);
  await page.goto('/collections');
  await expect(page.getByText('This page is being built.')).toBeVisible(); // The title is there before the answer.
  await page.route('**/api/v1/me', (route) => route.fulfill(problem(401, 'NOT_SIGNED_IN')));
  await page.getByRole('navigation').getByRole('link', { name: 'Loans', exact: true }).click();
  await expect(page).toHaveURL('/sign-in?back=%2Floans');
});

const shell = async (page: Page): Promise<void> => {
  await expect(page.getByRole('navigation').getByRole('link')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  expect(await axe(page)).toEqual([]);
};

test('before the answer there is no menu, and without one a page that can be tried again', async ({ page }) => {
  await hasSession(page);
  let answer = (): void => undefined;
  const wait = new Promise<void>((resolve) => (answer = resolve));
  let times = 0;
  await page.route('**/api/v1/me', async (route) => {
    times += 1;
    if (times === 1) await wait;
    await (times <= 3 ? route.abort() : route.fulfill({ json: OWNER }));
  });
  await page.goto('/reports');
  await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toBeVisible();
  await shell(page);
  answer();
  // It tries twice more by itself first.
  await expect(page.getByRole('heading', { name: "We couldn't load this page" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Check your internet.')).toBeVisible();
  expect(times).toBe(3);
  await shell(page);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('This page is being built.')).toBeVisible();
  if (!isPhone(page)) await expect(page.getByRole('navigation').getByRole('link', { name: 'Reports' })).toBeVisible();
});

test('who waited long for nothing gets the button at once', async ({ page }) => {
  await page.clock.install();
  await hasSession(page);
  let times = 0;
  await page.route('**/api/v1/me', () => (times += 1)); // Never an answer.
  await page.goto('/reports');
  await expect.poll(() => times).toBe(1);
  await page.clock.runFor(31_000);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  expect(times).toBe(1);
});

/** Opens a page as the owner, and then the next one with another answer. */
async function thenLoans(page: Page, answer: Parameters<Route['fulfill']>[0]): Promise<void> {
  await signInAs(page, OWNER);
  await page.goto('/collections');
  await expect(page.getByText('This page is being built.')).toBeVisible(); // The title is there before the answer.
  await page.evaluate(() => (document.documentElement.dataset.before = 'yes'));
  await page.route('**/api/v1/me', (route) => route.fulfill(answer));
  await page.getByRole('navigation').getByRole('link', { name: 'Loans', exact: true }).click();
}

test('who goes back after someone was signed out finds nothing of them, also without internet', async ({ page }) => {
  await signInAs(page, OWNER);
  await page.goto('/collections');
  await expect(page.getByText('This page is being built.')).toBeVisible();
  await page.context().clearCookies(); // Signed out in another tab.
  await page.getByRole('navigation').getByRole('link', { name: 'Loans', exact: true }).click();
  await expect(page).toHaveURL('/sign-in?back=%2Floans');
  await expect(title(page, 'Sign in to CredTeller')).toBeVisible();
  await page.route('**/api/v1/me', (route) => route.abort());
  await page.goBack();
  await expect(page).toHaveURL('/collections');
  await expect(page.getByRole('heading', { name: "We couldn't load this page" })).toBeVisible({ timeout: 10_000 });
  await shell(page);
  await expect(page.getByText(OWNER.name)).toHaveCount(0);
});

test('a refusal takes away what was read before', async ({ page }) => {
  await thenLoans(page, problem(403, 'NOT_ALLOWED'));
  const failed = page.getByRole('heading', { name: "We couldn't load this page" });
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(failed).toBeVisible();
  await shell(page);
  // And it doesn't come back when the internet goes.
  await page.route('**/api/v1/me', (route) => route.abort());
  await again.click();
  await expect(page.getByText('Check your internet.')).toBeVisible({ timeout: 10_000 });
  await shell(page);
  // Someone else still gets the app anew.
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: CASHIER }));
  await again.click();
  await expect(page.locator('html[data-before]')).toHaveCount(0);
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Borrowers' })).toBeVisible();
});

test('an error on our side leaves the page as it is', async ({ page }) => {
  const answered = page.waitForResponse((response) => response.url().endsWith('/me') && response.status() === 500);
  await thenLoans(page, problem(500, 'INTERNAL'));
  await answered;
  await expect(title(page, 'Loans')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByText('This page is being built.')).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Loans', exact: true })).toBeVisible();
});

test('someone else at the same browser gets the app anew', async ({ page }) => {
  await thenLoans(page, { json: CASHIER });
  await expect(page.locator('html[data-before]')).toHaveCount(0);
  // Before the styles are there, the titles of a phone and of a desktop show both.
  await expect(page.getByText('This page is being built.')).toBeVisible();
  await expect(title(page, 'Loans')).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Borrowers' })).toBeVisible();
});

test('a changed role works on the next tap', async ({ page }) => {
  await thenLoans(page, { json: { ...CASHIER, id: OWNER.id } });
  await expect(title(page, 'Loans')).toBeVisible();
  await expect(page.locator('html[data-before]')).toHaveCount(1);
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Borrowers' })).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link', { name: /^(Check|Reports|Settings)/ })).toHaveCount(0);
});
