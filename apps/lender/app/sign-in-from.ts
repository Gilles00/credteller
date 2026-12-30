/** The sign-in page, that leads back to this one. */
export const signInFrom = (address: string): string =>
  address === '/' ? '/sign-in' : `/sign-in?back=${encodeURIComponent(address)}`;
