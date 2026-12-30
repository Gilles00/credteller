// Answers of the API that are made up here, in the shapes of the contract, and what the pages to sign in have in common.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type Route } from '@playwright/test';

import type { ErrorCode, LenderAccess, Me, NextStep, User, Users } from '@credteller/api-client';

export const EMAIL = 'brian@example.com';
export const KATO = '6f1e1c1e-0000-4000-8000-000000000001';
export const NTINDA = '6f1e1c1e-0000-4000-8000-000000000002';

export const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 0) < 1024;
export const axe = async (page: Page): Promise<unknown> => (await new AxeBuilder({ page }).analyze()).violations;
export const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
export const code = (page: Page) => page.getByLabel('The 6-digit code from the email');
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

export const TICKET = 'a'.repeat(64);
export const next = (step: NextStep['next'], businesses: NextStep['businesses'] = []) => ({
  json: {
    next: step,
    businesses,
    ...(step === 'new_password' || step === 'choose' ? { ticket: TICKET } : {}),
  } satisfies NextStep,
});
export const problem = (status: number, name: ErrorCode, wait?: number) => ({
  status,
  contentType: 'application/problem+json',
  headers: wait === undefined ? {} : { 'Retry-After': String(wait) },
  body: JSON.stringify({ title: 'x', status, code: name }),
});

type Reply = Parameters<Route['fulfill']>[0];

/** Gives these answers one after another, the last one for ever, and tells what was sent. */
export async function answers(page: Page, address: string, ...replies: Reply[]): Promise<unknown[]> {
  const sent: unknown[] = [];
  await page.route(`**/api/v1/${address}`, async (route) => {
    const reply = replies[Math.min(sent.length, replies.length - 1)];
    sent.push(route.request().postDataJSON());
    await route.fulfill(reply);
  });
  return sent;
}

export const changeEmail = (page: Page) => page.getByRole('button', { name: 'Change email' }).filter({ visible: true });

export async function toTheCode(page: Page, password = ''): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Your email').fill(` ${EMAIL} `);
  await page.getByLabel('Password').fill(password);
  await button(page, 'Continue').click();
  await expect(title(page, 'Enter your sign-in code')).toBeVisible();
}

const ALL: LenderAccess = {
  collections: 'change',
  borrowers: 'change',
  applications: 'change',
  approve: 'change',
  loans: 'change',
  late_loans: 'change',
  checks: 'change',
  network: 'change',
  reports: 'change',
  loan_settings: 'change',
  billing: 'change',
};
export const NOTHING = Object.fromEntries(Object.keys(ALL).map((feature) => [feature, 'no'])) as LenderAccess;

// The people of the examples in Figma. None of them is real.
export const OWNER: Me = {
  id: '6f1e1c1e-0000-4000-8000-000000000021',
  name: 'Brian Kato',
  role: 'Owner',
  is_owner: true,
  owner: 'Brian Kato',
  business: 'Kato Quick Loans',
  branches: [
    { id: '6f1e1c1e-0000-4000-8000-000000000011', name: 'Mbarara' },
    { id: '6f1e1c1e-0000-4000-8000-000000000012', name: 'Ishaka' },
  ],
  access: ALL,
};
export const CASHIER: Me = {
  ...OWNER,
  id: '6f1e1c1e-0000-4000-8000-000000000022',
  name: 'Patience Atuhaire',
  role: 'Cashier',
  is_owner: false,
  branches: OWNER.branches.slice(0, 1),
  access: { ...NOTHING, collections: 'change', borrowers: 'see', loans: 'see' },
};
export const ACCOUNTANT: Me = {
  ...OWNER,
  id: '6f1e1c1e-0000-4000-8000-000000000023',
  name: 'Amina Nakku',
  role: 'Accountant',
  is_owner: false,
  access: { ...NOTHING, collections: 'see', loans: 'see', reports: 'see', billing: 'change' },
};

/** A session that this browser has. Whether it is still good, the API says. */
export async function hasSession(page: Page): Promise<void> {
  await page
    .context()
    .addCookies([
      { name: '__Host-ct', value: 'made-up', domain: 'localhost', path: '/', secure: true, httpOnly: true },
    ]);
}

export async function signInAs(page: Page, me: Me): Promise<void> {
  await hasSession(page);
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: me }));
}

const role = (id: string, name: string, access: Partial<LenderAccess>): Users['roles'][number] => ({
  id: `6f1e1c1e-0000-4000-8000-0000000000${id}`,
  name,
  access: { ...NOTHING, ...access },
});
const user = (id: string, more: Partial<User> & Pick<User, 'name' | 'role'>): User => ({
  id: `6f1e1c1e-0000-4000-8000-0000000000${id}`,
  phone: null,
  is_owner: false,
  branches: ['Mbarara'],
  status: 'active',
  last_sign_in_at: '2026-12-19T13:40:00Z',
  invitation: null,
  ...more,
});
export const invited = (name: string, email: string, more: Partial<NonNullable<User['invitation']>> = {}): User =>
  user('26', {
    name,
    role: 'Cashier',
    status: 'invited',
    last_sign_in_at: null,
    invitation: { email, sent_at: '2026-12-21T07:05:00Z', delivery: 'sent', reason: null, ...more },
  });

/** The list as Figma has it (Users and roles 1), with 4 of the 6 places taken. */
export const USERS: Users = {
  places: { used: 4, most: 6, each_branch: 3, branches: 2 },
  users: [
    user('21', { name: 'Brian Kato', role: 'Owner', is_owner: true, branches: null, phone: '0772 ••• 905' }),
    user('24', { name: 'Grace Ainebyona', role: 'Loan officer', branches: ['Ishaka'], phone: '0782 ••• 114' }),
    user('25', { name: 'Amina Nakku', role: 'Accountant', branches: null }),
    invited('Allan Mugume', 'allan@example.com'),
  ],
  roles: [
    role('31', 'Cashier', { collections: 'change', borrowers: 'see', loans: 'see' }),
    role('32', 'Accountant', { collections: 'see', loans: 'see', reports: 'see', billing: 'change' }),
  ],
};
