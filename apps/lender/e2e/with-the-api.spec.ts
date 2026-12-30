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

/** The email that came after this one, to this address. */
async function emailTo(page: Page, email: string, last: number): Promise<string> {
  let text = '';
  await expect(async () => {
    const [newest] = await emails(page);
    expect(newest?.to).toBe(email);
    expect(newest?.number).toBeGreaterThan(last);
    text = newest?.text ?? '';
  }).toPass();
  return text;
}

async function typeTheCode(page: Page, email: string, last: number, button = 'Sign in'): Promise<void> {
  await expect(page.getByLabel('The 6-digit code from the email')).toBeVisible();
  const code = /^\d{3} \d{3}$/m.exec(await emailTo(page, email, last))?.[0] ?? '';
  await page.getByLabel('The 6-digit code from the email').fill(code);
  await page.getByRole('button', { name: button }).click();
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
  const toTheChoice = async (): Promise<void> => {
    const last = await newest(page);
    await ask(page, 'joan@example.com');
    await typeTheCode(page, 'joan@example.com', last);
    await expect(page.getByRole('heading', { level: 1, name: 'Choose a business' })).toBeVisible();
  };
  await page.goto('/sign-in');
  await toTheChoice();
  // Who goes back starts from the beginning.
  await page.getByRole('button', { name: 'Change email' }).filter({ visible: true }).click();
  await expect(page.getByLabel('Your email')).toBeVisible();
  await toTheChoice();
  await page.getByRole('radio', { name: 'Ntinda Small Loans' }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/(collections)?$/);
  expect(await me(page)).toMatchObject({ name: 'Joan Atim', role: 'Loan officer', business: 'Ntinda Small Loans' });
});

test('nothing on the page tells whether an address is known', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'five wrong tries lock an address, and the words are the same on every width');
  // What the page says after each step, with the address itself taken out.
  const says = async (email: string, password?: string): Promise<string[]> => {
    const main = page.getByRole('main');
    const now = async () => (await main.innerText()).replaceAll(email, 'EMAIL').replace(/\d:\d\d/, 'M:SS');
    await page.context().clearCookies();
    await page.goto(password === undefined ? '/forgot-password' : '/sign-in');
    if (password === undefined) {
      await page.getByLabel('Your email').fill(email);
      await page.getByRole('button', { name: 'Send code' }).click();
    } else await ask(page, email, password);
    if (password) {
      await expect(main.getByRole('alert')).toBeVisible();
      return [await now()];
    }
    await expect(page.getByLabel('The 6-digit code from the email')).toBeVisible();
    const asked = await now();
    await page.getByLabel('The 6-digit code from the email').fill('000000');
    await page.getByLabel('The 6-digit code from the email').press('Enter');
    await expect(page.getByText('That code is wrong. Check the email and try again.')).toBeVisible();
    return [asked, await now()];
  };
  const last = await newest(page);
  const nobody = await says('nobody@example.com', '');
  const forgot = await says('nobody@example.com');
  expect(await newest(page)).toBe(last); // Nobody gets an email.
  // Patience has no password, and Ritah has one but doesn't type it.
  expect(await says('patience@example.com', '')).toEqual(nobody);
  expect(await says('ritah@example.com', '')).toEqual(nobody);
  // For a new password it is the other way round: only Ritah gets an email.
  expect(await says('patience@example.com')).toEqual(forgot);
  expect(await says('ritah@example.com')).toEqual(forgot);
  const wrong = await says('nobody@example.com', 'horse battery 8');
  expect(await says('patience@example.com', 'horse battery 8')).toEqual(wrong);
  expect(await says('ritah@example.com', 'horse battery 8')).toEqual(wrong);
});

test('a new password, by the code or by the link, signs its owner out everywhere else', async ({ page, browser }) => {
  const forgot = async (there: Page): Promise<number> => {
    const last = await newest(page);
    await there.goto('/forgot-password');
    await there.getByLabel('Your email').fill('ritah@example.com');
    await there.getByRole('button', { name: 'Send code' }).click();
    await expect(there.getByRole('heading', { level: 1, name: 'Enter the reset code' })).toBeVisible();
    return last;
  };
  const save = async (there: Page): Promise<void> => {
    const password = crypto.randomUUID(); // The API asks a list of leaked ones, and this is on none.
    await there.getByLabel('New password').fill(password);
    await there.getByLabel('Confirm password').fill(password);
    await there.getByRole('button', { name: 'Save and sign in' }).click();
    await expect(there).toHaveURL(/\/(collections)?$/);
    expect(await me(there)).toMatchObject({ name: 'Ritah Nankya', business: 'Ntinda Small Loans' });
  };
  await typeTheCode(page, 'ritah@example.com', await forgot(page), 'Continue');
  await expect(page.getByRole('heading', { level: 1, name: 'Set a new password' })).toBeVisible();
  // Whoever uses this browser next has its cookies, and not what the page knows.
  const next = await page.request.post('/api/v1/new-password', {
    headers: { 'Sec-Fetch-Site': 'same-origin' },
    data: { password: crypto.randomUUID() },
  });
  expect([next.status(), await next.json()]).toMatchObject([410, { code: 'CODE_ENDED' }]);
  await save(page);

  const other = await browser.newContext();
  const elsewhere = await other.newPage();
  const last = await forgot(elsewhere);
  const link = /\/sign-in\/link#\S+/.exec(await emailTo(page, 'ritah@example.com', last))?.[0] ?? '';
  // Only in the browser that asked for it. That doesn't use it up.
  await page.goto(link);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText("That link doesn't work")).toBeVisible();
  expect(await me(page)).toMatchObject({ name: 'Ritah Nankya' });
  await elsewhere.goto(link);
  await elsewhere.getByRole('button', { name: 'Continue' }).click();
  await save(elsewhere);
  expect(await me(page)).toMatchObject({ code: 'NOT_SIGNED_IN' });
  await other.close();
});

test('the menu and the name come from the API, and who is signed out goes to the sign-in page and back', async ({
  page,
  isMobile,
}) => {
  const last = await newest(page);
  await page.goto('/loans?late=yes');
  await expect(page).toHaveURL('/sign-in?back=%2Floans%3Flate%3Dyes');
  await ask(page, 'patience@example.com');
  await typeTheCode(page, 'patience@example.com', last);
  await expect(page).toHaveURL('/loans?late=yes');
  // A cashier's menu.
  const links = page.getByRole('navigation').getByRole('link').filter({ visible: true });
  await expect(links).toHaveText(['Collections', 'Loans', 'Borrowers', ...(isMobile ? ['More'] : [])]);
  if (isMobile) {
    await links.last().click();
    await expect(page.getByRole('main').getByText('Kato Quick Loans')).toBeVisible();
  } else {
    await expect(page.getByRole('navigation').getByText('Patience Atuhaire')).toBeVisible();
    await expect(page.getByRole('navigation').getByText(/^Cashier · /)).toBeVisible();
  }
  // As the button to sign out will do. No page has it yet.
  const out = await page.request.post('/api/v1/sign-out', { headers: { 'Sec-Fetch-Site': 'same-origin' } });
  expect(out.status()).toBe(204);
  await page.getByRole('navigation').getByRole('link', { name: 'Borrowers' }).filter({ visible: true }).click();
  await expect(page).toHaveURL('/sign-in?back=%2Fborrowers');
  await expect(page.getByText('Patience Atuhaire')).toHaveCount(0);
});

test('an owner invites someone, who joins once, gets another role, and is out until access is on again', async ({
  page,
  browser,
  isMobile,
}) => {
  const [name, email] = isMobile ? ['Allan Mugume', 'allan@example.com'] : ['Grace Ainebyona', 'grace@example.com'];
  const first = await newest(page);
  await page.goto('/sign-in?back=/settings/users');
  await ask(page, 'brian@example.com', 'horse battery 9');
  await typeTheCode(page, 'brian@example.com', first);
  await expect(page.getByRole('heading', { name: /^\d of 6 users$/ })).toBeVisible();
  const last = await newest(page);
  await page.getByRole('button', { name: 'Add a user' }).filter({ visible: true }).click();
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Phone number').fill('0772 640 318');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Role', { exact: true }).selectOption('Cashier');
  await page.getByLabel('Branch').selectOption('Mbarara');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(`Invitation sent to ${name}`)).toBeVisible();
  const link = /\/join#\S+/.exec(await emailTo(page, email, last))?.[0] ?? '';

  const other = await browser.newContext();
  const theirs = await other.newPage();
  await theirs.goto(link);
  await expect(theirs.getByRole('heading', { level: 1, name: 'Join Kato Quick Loans' })).toBeVisible();
  const before = await newest(page);
  await theirs.getByRole('button', { name: 'Send code' }).click();
  await typeTheCode(theirs, email, before, 'Join');
  await expect(theirs).toHaveURL('/collections');
  expect(await me(theirs)).toMatchObject({ name, role: 'Cashier', is_owner: false, branches: [{ name: 'Mbarara' }] });
  await theirs.goto('/settings/users');
  await expect(theirs.getByRole('heading', { name: "You can't open Users and roles" })).toBeVisible();
  await theirs.goto(link);
  await expect(theirs.getByText("This invitation doesn't work any more")).toBeVisible();

  await page.reload();
  await expect(page.getByText(name).filter({ visible: true })).toBeVisible();
  await expect(page.getByText('Invited', { exact: true }).filter({ visible: true })).toHaveCount(0);

  // What the owner does works on their next request, in the session that they have.
  const openThem = async (): Promise<void> => {
    await page
      .getByRole('link', { name: isMobile ? new RegExp(name) : `Open ${name}` })
      .filter({ visible: true })
      .click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  };
  await openThem();
  await expect(page.getByText(/^(Chrome|A browser).* on /)).toBeVisible();
  await page.getByRole('button', { name: 'Change role or branch' }).filter({ visible: true }).click();
  await page.getByLabel('New role').selectOption('Loan officer');
  await page.getByLabel('Branch').selectOption('Ishaka');
  await page.getByRole('button', { name: 'Change role', exact: true }).click();
  await expect(page).toHaveURL('/settings/users');
  expect(await me(theirs)).toMatchObject({ name, role: 'Loan officer', branches: [{ name: 'Ishaka' }] });
  await openThem();
  await page.getByRole('button', { name: 'Turn off access' }).filter({ visible: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Turn off access' }).click();
  await expect(page).toHaveURL('/settings/users');
  expect(await me(theirs)).toMatchObject({ code: 'NOT_SIGNED_IN' });

  await openThem();
  await page.getByRole('button', { name: 'Turn on access' }).filter({ visible: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Turn on access' }).click();
  await expect(page.getByText(`${name.split(' ')[0] ?? ''}'s access is on`)).toBeVisible();
  expect(await me(theirs)).toMatchObject({ code: 'NOT_SIGNED_IN' });
  const again = await newest(page);
  await theirs.goto('/sign-in');
  await ask(theirs, email);
  await typeTheCode(theirs, email, again);
  await expect(theirs).toHaveURL(/\/(collections)?$/);
  expect(await me(theirs)).toMatchObject({ name, role: 'Loan officer', branches: [{ name: 'Ishaka' }] });
  await other.close();
});

test('an owner makes a role, changes it and takes it away, and a changed Accountant is a copy', async ({
  page,
  isMobile,
}) => {
  // roles.spec.ts looks at both widths. Signing in once more here would be too often for one address.
  test.skip(!isMobile, 'what the API does is the same on every width');
  const name = 'Teller';
  const last = await newest(page);
  await page.goto('/sign-in?back=/settings/roles');
  await ask(page, 'brian@example.com', 'horse battery 9');
  await typeTheCode(page, 'brian@example.com', last);
  const open = async (role: string): Promise<void> => {
    await page
      .getByRole('link', { name: new RegExp(`^${role}`) })
      .filter({ visible: true })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: role })).toBeVisible();
  };
  const press = (button: string) => page.getByRole('button', { name: button }).filter({ visible: true }).click();
  const level = (feature: string, word: string) =>
    page.getByRole('group', { name: feature }).getByRole('radio', { name: word, exact: true });
  const takeAway = async (): Promise<void> => {
    await press('Take away');
    await page.getByRole('dialog').getByRole('button', { name: 'Take away' }).click();
    await expect(page).toHaveURL('/settings/roles');
  };

  await page.getByRole('link', { name: 'Create a role' }).filter({ visible: true }).click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Start from').selectOption('Accountant');
  await level('Reports', 'No').click();
  await press('Save role');
  await expect(page).toHaveURL('/settings/roles');
  await open(name);
  await expect(level('Reports', 'No')).toBeChecked();
  await expect(level('Plan, checks and payments', 'Change')).toBeChecked();
  await page.getByLabel('Name', { exact: true }).fill('cashier');
  await press('Save role');
  await expect(page.getByText('There is a role with this name already')).toBeVisible();
  await page.getByRole('link', { name: 'Cancel' }).filter({ visible: true }).click();
  await open(name);
  await takeAway();
  await expect(page.getByText(name, { exact: true })).toHaveCount(0);

  // Someone has this one. They get the copy, which then has to stay.
  await open('Accountant');
  await expect(page.getByText('Give them another role first.')).toHaveCount(0);
  await level('Borrowers and consent forms', 'See').click();
  await press('Save role');
  await expect(page).toHaveURL('/settings/roles');
  await open('Accountant');
  await expect(level('Borrowers and consent forms', 'See')).toBeChecked();
  await expect(page.getByText('1 user. Give them another role first.')).toBeVisible();
});
