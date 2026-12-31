// Answers of the API that are made up here, in the shapes of the contract, and what the pages to sign in have in common.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type Route } from '@playwright/test';

import type { ErrorCode, MyApp, NextStep, StaffAccess, StaffMe } from '@credteller/api-client';

export const EMAIL = 'sarah@example.com';
export const PASSWORD = 'horse battery 99';
export const TICKET = 'a'.repeat(64);

export type Reply = Parameters<Route['fulfill']>[0];

export const next = (step: NextStep['next']): Reply => ({
  json: {
    next: step,
    businesses: [],
    ...(['new_password', 'app', 'set_up_app'].includes(step) ? { ticket: TICKET } : {}),
  } satisfies NextStep,
});
export const problem = (status: number, code: ErrorCode, fields?: Record<string, string[]>): Reply => ({
  status,
  contentType: 'application/problem+json',
  body: JSON.stringify({ title: 'x', status, code, ...(fields ? { fields } : {}) }),
});

/** Gives these answers one after another, the last one for ever, and tells what was sent. */
export async function answers(page: Page, address: string, ...replies: Reply[]): Promise<unknown[]> {
  const sent: unknown[] = [];
  await page.route(`**/api/v1/staff/${address}`, async (route) => {
    const reply = replies[Math.min(sent.length, replies.length - 1)];
    sent.push(route.request().postDataJSON());
    await route.fulfill(reply);
  });
  return sent;
}

/** Next puts the title of a page there a moment after its content, so this waits for it. A page without one fails. */
export const axe = async (page: Page): Promise<unknown> => {
  await expect(page).toHaveTitle(/CredTeller/);
  return (await new AxeBuilder({ page }).analyze()).violations;
};
export const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const code = (page: Page) => page.getByLabel('Code', { exact: true });
export const password = (page: Page) => page.getByLabel('Password', { exact: true });

export async function signIn(page: Page, address = '/sign-in'): Promise<void> {
  await page.goto(address);
  await page.getByLabel('Email').fill(` ${EMAIL} `);
  await password(page).fill(PASSWORD);
  await button(page, 'Continue').click();
}

export const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 0) < 1024;

const ALL: StaffAccess = {
  lenders: 'change',
  verification: 'change',
  network: 'see',
  disputes: 'change',
  consent_audit: 'change',
  flags: 'change',
  payments: 'change',
  plans: 'change',
  free_access: 'change',
  rules: 'change',
  places: 'change',
  sales_reps: 'change',
  lender_feedback: 'change',
  audit_log: 'see',
};
const NOTHING = Object.fromEntries(Object.keys(ALL).map((feature) => [feature, 'no'])) as StaffAccess;

// The people of the examples in Figma. None of them is real.
export const ADMIN: StaffMe = {
  id: '6f1e1c1e-0000-4000-8000-000000000031',
  name: 'Sarah Nambi',
  role: 'Main admin',
  is_main_admin: true,
  main_admin: 'Sarah Nambi',
  access: ALL,
  rights: ['see_full_nin', 'suspend_lender', 'turn_network_off'],
};
export const FINANCE: StaffMe = {
  ...ADMIN,
  id: '6f1e1c1e-0000-4000-8000-000000000032',
  name: 'Peace Akello',
  role: 'Finance officer',
  is_main_admin: false,
  access: {
    ...NOTHING,
    lenders: 'see',
    payments: 'change',
    plans: 'change',
    free_access: 'change',
    places: 'see',
    sales_reps: 'change',
  },
  rights: [],
};
export const SALES_REP: StaffMe = {
  ...FINANCE,
  id: '6f1e1c1e-0000-4000-8000-000000000033',
  name: 'Esther Nakimuli',
  role: 'Sales rep',
  access: NOTHING,
  rights: ['work_as_sales_rep'],
};

/** A session that this browser has. Whether it is still good, the API says. */
export async function hasSession(page: Page): Promise<void> {
  await page
    .context()
    .addCookies([
      { name: '__Host-ct', value: 'made-up', domain: 'localhost', path: '/', secure: true, httpOnly: true },
    ]);
}

/** Nothing to say about a main admin's own app. */
export const APP: MyApp = { codes_left: 8, codes_seen: true, main_admins: 2 };

export async function signInAs(page: Page, me: StaffMe): Promise<void> {
  await hasSession(page);
  await page.route('**/api/v1/staff/me', (route) => route.fulfill({ json: me }));
  await page.route('**/api/v1/staff/me/app', (route) => route.fulfill({ json: APP }));
  await page.route('**/api/v1/staff/me/app/codes/seen', (route) => route.fulfill({ status: 204 }));
}
