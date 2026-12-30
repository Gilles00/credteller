// Answers of the API that are made up here, in the shapes of the contract, and what the pages to sign in have in common.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type Route } from '@playwright/test';

import type { ErrorCode, NextStep } from '@credteller/api-client';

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
