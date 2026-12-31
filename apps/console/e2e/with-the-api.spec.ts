// Joining and signing in for real: the API, its database and the page with the emails (scripts/e2e-api.sh).
import { expect, test, type Page } from '@playwright/test';

import { codeOf, picture, scan } from './authenticator-app.ts';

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
  await page.waitForURL('/sign-in');
  await signIn(page, email, 'horse battery 8');
  await expect(page.getByText('That email or password is wrong')).toBeVisible();
  await signIn(page, email, PASSWORD);
  await typeTheCode(page, email);
  // The menu of the role, and then out again.
  const links = page.getByRole('navigation').getByRole('link').filter({ visible: true });
  await expect(links.first()).toHaveText(role === 'Support' ? 'Overview' : 'Today');
  await expect(page.getByRole('link', { name: 'Users' })).toHaveCount(0);
  expect(await me(page)).toMatchObject({ name, role, is_main_admin: false });
  await page.goto('/more');
  await expect(links.first()).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).filter({ visible: true }).click();
  await expect(page).toHaveURL('/sign-in');
  expect(await me(page)).toMatchObject({ code: 'NOT_SIGNED_IN' });
  await page.goto('/more');
  await expect(page).toHaveURL('/sign-in?back=%2Fmore');
  await expect(page.getByText(name)).toHaveCount(0);
});

test('a main admin gets in with the authenticator app, and never with a code by email alone', async ({ page }) => {
  test.skip(test.info().project.name.startsWith('phone'), 'once is enough: it is set up only once');
  await signIn(page, 'sarah@example.com', PASSWORD);
  await typeTheCode(page, 'sarah@example.com');
  await expect(picture(page)).toBeVisible();
  // Asked in another tab, because this page goes on from here.
  const tab = await page.context().newPage();
  expect(await me(tab), 'the code let nobody in').toMatchObject({ code: 'NOT_SIGNED_IN' });
  await tab.close();
  const address = await scan(page);
  const appCode = page.getByLabel('Code from your authenticator app');
  await appCode.fill(codeOf(address));
  await page.getByRole('button', { name: 'Go on' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(8);
  const written = (await page.getByRole('listitem').first().textContent()) ?? '';
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Go on' }).click();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Overview' })).toBeVisible();
  expect(await me(page)).toMatchObject({ name: 'Sarah Nambi', is_main_admin: true });

  // From now on the app, or one of those codes. A code of the app works once, so this is the next one.
  await signIn(page, 'sarah@example.com', PASSWORD);
  await appCode.fill(codeOf(address, 1));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Overview' })).toBeVisible();
  await signIn(page, 'sarah@example.com', PASSWORD);
  await page.getByRole('button', { name: 'I lost my phone' }).click();
  await page.getByLabel('Code that you wrote down').fill(written);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Overview' })).toBeVisible();
  expect(await me(page)).toMatchObject({ name: 'Sarah Nambi', is_main_admin: true });

  // Adds someone, gives them another role, and turns their access off: they are in the list with it.
  await page.goto('/users');
  await page.getByRole('button', { name: 'Add a user' }).filter({ visible: true }).click();
  await page.getByLabel('Full name').fill('Ruth Nabirye');
  await page.getByLabel('Email', { exact: true }).fill('ruth@example.com');
  await page.getByLabel('Role', { exact: true }).selectOption('Support');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText('Invitation sent to Ruth Nabirye')).toBeVisible();
  expect(await emailTo(page, 'ruth@example.com', /\/join#/)).toMatch(/\/join#/);
  await page.goto('/users');
  await page.getByRole('link', { name: 'Open Peace Akello' }).click();
  await page.getByRole('button', { name: 'Change role' }).click();
  await page.getByLabel('New role').selectOption('Viewer');
  await page.getByLabel('Reason (kept in the audit log)').fill('Another job.');
  await page.getByRole('dialog').getByRole('button', { name: 'Change role' }).click();
  await expect(page.getByText(/^Viewer · added/)).toBeVisible();
  await page.getByRole('button', { name: 'Turn off access' }).click();
  await page.getByLabel('Reason (kept in the audit log)').fill('Left us.');
  await page.getByRole('dialog').getByRole('button', { name: 'Turn off access' }).click();
  await expect(page.getByRole('heading', { name: 'What Peace could do' })).toBeVisible();
  await emailTo(page, 'peace@example.com', /turned off your access/);

  // Makes a role, changes it, and takes it away again.
  await page.goto('/users/roles');
  await page.getByRole('link', { name: 'Create a role' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Regional support');
  await page.getByLabel('Start from').selectOption('Support');
  await page.getByRole('button', { name: 'Save role' }).click();
  await page.getByRole('link', { name: 'Open Regional support' }).click();
  await page.getByRole('group', { name: 'Flags', exact: true }).getByRole('radio', { name: 'Change' }).click();
  await page.getByRole('group', { name: 'Suspend a lender' }).getByRole('radio', { name: 'Yes' }).click();
  await page.getByRole('button', { name: 'Save role' }).click();
  await page.getByLabel('Reason (kept in the audit log)').fill('More work.');
  await page.getByRole('dialog').getByRole('button', { name: 'Save role' }).click();
  await expect(page.getByText('Changes 3, sees 5')).toBeVisible();
  await page.getByRole('link', { name: 'Open Regional support' }).click();
  await page.getByRole('button', { name: 'Take away' }).click();
  await page.getByLabel('Reason (kept in the audit log)').fill('Nobody needs it.');
  await page.getByRole('dialog').getByRole('button', { name: 'Take away' }).click();
  await expect(page.getByText('The role is taken away')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Regional support' })).toHaveCount(0);
});
