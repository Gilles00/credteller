// Answers of the API that are made up here, in the shapes of the contract, and what the pages to sign in have in common.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type Route } from '@playwright/test';

import type { ErrorCode, NextStep } from '@credteller/api-client';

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
