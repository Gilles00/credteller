// Settings from environment variables, checked when the app starts. A message names the variable, never its value.

export class SettingError extends Error {}

/** An address with no path: https, or http on this machine only. */
export function originFrom(environment: Readonly<Record<string, string | undefined>>, name: string): string {
  const value = environment[name]?.trim();
  if (!value) throw new SettingError(`${name} is not set`);
  if (!URL.canParse(value)) throw new SettingError(`${name} must be an address`);
  const url = new URL(value);
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.origin !== value || !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) {
    throw new SettingError(`${name} must be an https address with no path`);
  }
  return url.origin;
}

// Next puts every NEXT_PUBLIC_ variable into the page, where anyone can read it. Only these may exist.
const PUBLIC_NAMES: readonly string[] = [
  'NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG', // Vercel always adds it, for its own statistics, which we don't use.
];

/** Stops the app when a variable that everyone could read isn't on the list. */
export function refuseUnknownPublicNames(environment: Readonly<Record<string, string | undefined>>): void {
  const unknown = Object.keys(environment).filter((n) => n.startsWith('NEXT_PUBLIC_') && !PUBLIC_NAMES.includes(n));
  if (unknown.length > 0) throw new SettingError(`not allowed to be public: ${unknown.join(', ')}`);
}
