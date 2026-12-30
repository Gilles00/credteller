// Joining and signing in for real: the API, its database and the page with the emails (scripts/e2e-api.sh).
import { expect, test, type Page } from '@playwright/test';

const EMAILS = 'http://127.0.0.1:8000/dev/email';
const PASSWORD = 'horse battery 9';

/** The newest email to this address. Opening the page with the emails also does the work that waits. */
async function emailTo(page: Page, address: string, about: RegExp): Promise<string> {
  let found = '';
  await expect(async () => {
    const html = await (await page.request.get(EMAILS)).text();
    const all = [...html.matchAll(/<h2><a href="\/dev\/email\/\d+">.*?<p>To (\S+),.*?<pre[^>]*>(.*?)<\/pre>/gs)];
    found = all.find(([, to, text]) => to === address && about.test(text ?? ''))?.[2] ?? '';
    expect(found).toMatch(about);
  }).toPass();
  return found;
}
const CODE = /^\d{3} \d{3}$/m;

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Continue' }).click();
}

async function typeTheCode(page: Page, email: string): Promise<void> {
  const field = page.getByLabel('Code', { exact: true });
  await expect(field).toBeVisible();
  await field.fill(CODE.exec(await emailTo(page, email, CODE))?.[0] ?? '');
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Who the API says is signed in, in this browser. */
async function me(page: Page): Promise<unknown> {
  await page.goto('/api/v1/staff/me');
  return JSON.parse((await page.locator('body').textContent()) ?? '');
}

test('who was invited joins with the link in the email, once, and then signs in', async ({ page }, { project }) => {
  const [email, name, role] = project.name.startsWith('phone')
    ? ['moses@example.com', 'Moses Okello', 'Sales rep']
    : ['isaac@example.com', 'Isaac Mugisha', 'Support'];
  const link = /\/join#\S+/.exec(await emailTo(page, email, /\/join#/))?.[0] ?? '';
  await page.goto(link);
  await expect(page.getByText(`Your role at CredTeller is ${role}.`)).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Type it again').fill(PASSWORD);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Save and go on' }).click();
  await expect(page.getByRole('heading', { name: 'Your password is saved' })).toBeVisible();
  expect(await me(page), 'the link signs nobody in').toMatchObject({ code: 'NOT_SIGNED_IN' });
  await page.goto(link);
  await expect(page.getByText("This invitation doesn't work any more")).toBeVisible();
  await page.getByRole('link', { name: 'Sign in' }).click();
  await signIn(page, email, 'horse battery 8');
  await expect(page.getByText('That email or password is wrong')).toBeVisible();
  await signIn(page, email, PASSWORD);
  await typeTheCode(page, email);
  await expect(page.getByRole('navigation').first()).toBeVisible();
  expect(await me(page)).toMatchObject({ name, role, is_main_admin: false });
});

test('a main admin doesn’t get in with the password and a code by email alone', async ({ page }) => {
  test.skip(test.info().project.name.startsWith('phone'), 'once is enough: within 45 seconds no second code goes out');
  await signIn(page, 'sarah@example.com', PASSWORD);
  const right = page.waitForResponse((response) => response.url().endsWith('/staff/sign-in/code'));
  await typeTheCode(page, 'sarah@example.com');
  expect(await (await right).json()).toMatchObject({ next: 'set_up_app' });
  expect(await me(page)).toMatchObject({ code: 'NOT_SIGNED_IN' });
});
