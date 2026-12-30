// Where someone goes on after signing in. It stands in the address of the page, so anyone can write anything there.

const APP = 'http://app.invalid';
// Nobody goes back to signing in, and the API isn't a page.
const NOT_BACK_TO = /^\/(sign-in|forgot-password|api)(\/|$)/;

/** A page of the app itself, or its first page: never an address of another site. */
export function ownAddress(asked: string | undefined): string {
  if (!asked?.startsWith('/') || !URL.canParse(asked, APP)) return '/';
  const { origin, pathname, search } = new URL(asked, APP);
  // Read the way a browser reads it: `//` and `/\` begin the name of another site, also when `/x/..` stood before it.
  if (origin !== APP || pathname.startsWith('//') || NOT_BACK_TO.test(pathname)) return '/';
  return pathname + search;
}
