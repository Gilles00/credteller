import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { signInFrom } from './sign-in-from.ts';

const SESSION = '__Host-ct'; // apps/api/credteller/accounts/sessions.py

/** What stands after the ? in the address, as Next.js gives it to a page. */
export type Search = Record<string, string | string[] | undefined>;

/**
 * Leads to the sign-in page at once when this browser has no session at all. It protects nothing: with an old or a made-up
 * cookie the page opens without anything in it, and then the API says who it is.
 */
export async function onlySignedIn(address: string, search: Search): Promise<void> {
  if ((await cookies()).has(SESSION)) return;
  const all = Object.entries(search).flatMap(([name, value]) => [value ?? []].flat().map((one) => [name, one]));
  redirect(signInFrom(all.length ? `${address}?${new URLSearchParams(all).toString()}` : address));
}
