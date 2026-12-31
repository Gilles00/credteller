// Nobody sees anything of the console before the API said who they are. What is the same for both apps (packages/account) has
// more tests in the lender app's signed-out.spec.ts.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { PAGES } from '../app/pages.ts';
import { ADMIN, SALES_REP, answers, axe, hasSession, isPhone, problem, signInAs, title } from './made-up-answers.ts';

const ADDRESSES = [
  ...Object.values(PAGES).map(({ href }) => href),
  `/users/${ADMIN.id}`,
  '/users/roles',
  '/users/roles/new',
  `/users/roles/${ADMIN.id}`,
];
const from = (address: string): string =>
  address === '/' ? '/sign-in' : `/sign-in?back=${encodeURIComponent(address)}`;

/** Nothing of a menu or a person, in what the app itself sends. */
function holdsNothing(html: string): void {
  for (const { href, label } of Object.values(PAGES)) {
    if (href !== '/') expect(html, href).not.toContain(`href="${href}"`);
    expect(html, label).not.toContain(`>${label}</a>`);
  }
  for (const word of [ADMIN.name, ADMIN.role, 'NINs masked']) expect(html).not.toContain(word);
}

test('without a session every page leads to the sign-in page, and holds nothing', async ({ request }) => {
  expect(ADDRESSES.length).toBeGreaterThan(14);
  for (const address of ADDRESSES) {
    const answer = await request.get(address, { maxRedirects: 0 });
    expect([answer.status(), answer.headers().location], address).toEqual([307, from(address)]);
    holdsNothing(await answer.text());
  }
  const answer = await request.get('/lenders?late=yes&town=a%26b&town=c', { maxRedirects: 0 });
  expect(answer.headers().location).toBe(from('/lenders?late=yes&town=a%26b&town=c'));
});

// Without a session: to get in, the rules that people read before they can, and what no deployment shows.
const OPEN = /^(sign-in|forgot-password|join|rules-for-staff|components)\//;

test('a page with a folder of its own asks for a session too', () => {
  const pages = readdirSync('app', { recursive: true, encoding: 'utf8' }).filter(
    (name) => path.basename(name) === 'page.tsx' && !OPEN.test(name),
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
    await expect(title(page, 'CredTeller staff')).toBeVisible();
  }
});

test('a session that ends while the app is open leads there with the next tap, and back', async ({ page }) => {
  await signInAs(page, ADMIN);
  await page.goto('/verification');
  await expect(page.getByText('This page is being built.')).toBeVisible(); // The title is there before the answer.
  await page.route('**/api/v1/staff/me', (route) => route.fulfill(problem(401, 'NOT_SIGNED_IN')));
  await page.getByRole('navigation').getByRole('link', { name: 'Lenders', exact: true }).click();
  await expect(page).toHaveURL('/sign-in?back=%2Flenders');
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
  await page.route('**/api/v1/staff/me', async (route) => {
    times += 1;
    if (times === 1) await wait;
    await (times <= 3 ? route.abort() : route.fulfill({ json: ADMIN }));
  });
  await page.goto('/payments');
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
  if (!isPhone(page)) await expect(page.getByRole('navigation').getByRole('link', { name: 'Payments' })).toBeVisible();
});

test('someone else at the same browser gets the app anew, and nothing of who was before', async ({ page }) => {
  await signInAs(page, ADMIN);
  await page.goto('/verification');
  await expect(page.getByText('This page is being built.')).toBeVisible(); // The title is there before the answer.
  await page.evaluate(() => (document.documentElement.dataset.before = 'yes'));
  await page.route('**/api/v1/staff/me', (route) => route.fulfill({ json: SALES_REP }));
  await page.getByRole('navigation').getByRole('link', { name: 'Lenders', exact: true }).click();
  await expect(page.locator('html[data-before]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: "You can't open Lenders" })).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Verification' })).toHaveCount(0);
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Follow-ups' })).toBeVisible();
});
