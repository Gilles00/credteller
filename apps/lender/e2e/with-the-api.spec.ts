// Signing in for real: the API, its database and the code from the page with the emails (scripts/e2e-api.sh).
import { expect, test, type Page } from '@playwright/test';

const EMAILS = 'http://127.0.0.1:8000/dev/email';

/** The emails that were made so far, the newest first. Opening the page also does the work that waits. */
async function emails(page: Page): Promise<{ number: number; to: string; text: string }[]> {
  const html = await (await page.request.get(EMAILS)).text();
  return [...html.matchAll(/<h2><a href="\/dev\/email\/(\d+)">.*?<p>To (\S+),.*?<pre[^>]*>(.*?)<\/pre>/gs)].map(
    ([, number, to, text]) => ({ number: Number(number), to: to ?? '', text: text ?? '' }),
  );
}

async function ask(page: Page, email: string, password = ''): Promise<void> {
  await page.getByLabel('Your email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Continue' }).click();
}

async function typeTheCode(page: Page, email: string, last: number): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'Enter your sign-in code' })).toBeVisible();
  let code = '';
  await expect(async () => {
    const [newest] = await emails(page);
    expect(newest?.to).toBe(email);
    expect(newest?.number).toBeGreaterThan(last);
    code = /^\d{3} \d{3}$/m.exec(newest?.text ?? '')?.[0] ?? '';
    expect(code).not.toBe('');
  }).toPass();
  await page.getByLabel('The 6-digit code from the email').fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const newest = async (page: Page): Promise<number> => (await emails(page))[0]?.number ?? 0;

/** Who the API says is signed in, in this browser. */
async function me(page: Page): Promise<unknown> {
  await page.goto('/api/v1/me');
  return JSON.parse((await page.locator('body').textContent()) ?? '');
}

test('an owner gets in with the password and the code, and not with a wrong one', async ({ page }) => {
  const last = await newest(page);
  await page.goto('/sign-in?back=/loans');
  await ask(page, 'brian@example.com', 'horse battery 8');
  await expect(page.getByText('That email or password is wrong')).toBeVisible();
  await ask(page, 'Brian@Example.com', 'horse battery 9');
  await typeTheCode(page, 'brian@example.com', last);
  await expect(page).toHaveURL('/loans');
  expect(await me(page)).toMatchObject({ name: 'Brian Kato', is_owner: true, business: 'Kato Quick Loans' });
});

test('someone at two businesses gets in with a code only, and opens the one they chose', async ({ page }) => {
  const last = await newest(page);
  await page.goto('/sign-in');
  await ask(page, 'joan@example.com');
  await typeTheCode(page, 'joan@example.com', last);
  await page.getByRole('radio', { name: 'Ntinda Small Loans' }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/(collections)?$/);
  expect(await me(page)).toMatchObject({ name: 'Joan Atim', role: 'Loan officer', business: 'Ntinda Small Loans' });
});

test('nothing on the page tells whether an address is known', async ({ page }) => {
  // What the page says after each step, with the address itself taken out.
  const says = async (email: string, password: string): Promise<string[]> => {
    const main = page.getByRole('main');
    const now = async () => (await main.innerText()).replaceAll(email, 'EMAIL').replace(/\d:\d\d/, 'M:SS');
    await page.context().clearCookies();
    await page.goto('/sign-in');
    await ask(page, email, password);
    if (password !== '') {
      await expect(main.getByRole('alert')).toBeVisible();
      return [await now()];
    }
    await expect(page.getByRole('heading', { level: 1, name: 'Enter your sign-in code' })).toBeVisible();
    const asked = await now();
    await page.getByLabel('The 6-digit code from the email').fill('000000');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('That code is wrong. Check the email and try again.')).toBeVisible();
    return [asked, await now()];
  };
  const last = await newest(page);
  const nobody = await says('nobody@example.com', '');
  expect(await newest(page)).toBe(last); // Nobody gets an email.
  // Patience has no password, and Ritah has one but doesn't type it.
  expect(await says('patience@example.com', '')).toEqual(nobody);
  expect(await says('ritah@example.com', '')).toEqual(nobody);
  const wrong = await says('nobody@example.com', 'horse battery 8');
  expect(await says('patience@example.com', 'horse battery 8')).toEqual(wrong);
  expect(await says('ritah@example.com', 'horse battery 8')).toEqual(wrong);
});
