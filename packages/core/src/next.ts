// The Next.js settings that every app shares.
import { originFrom, refuseUnknownPublicNames } from './env.ts';
import { staticSecurityHeaders } from './security.ts';
import { checkVisitorKey } from './visitor.ts';

interface Rewrite {
  source: string;
  destination: string;
}

/**
 * The browser only ever talks to its own app. `/api/…` is passed on to the Django API, so the sign-in cookie belongs
 * to that one app, and no other site can call the API with it (docs/architecture/sign-in.md).
 */
export function apiRewrites(environment: Readonly<Record<string, string | undefined>>): Rewrite[] {
  refuseUnknownPublicNames(environment);
  checkVisitorKey(environment);
  return [{ source: '/api/v1/:path*', destination: `${originFrom(environment, 'API_ORIGIN')}/v1/:path*` }];
}

export const sharedConfig = {
  transpilePackages: ['@credteller/account', '@credteller/api-client', '@credteller/core', '@credteller/ui'],
  poweredByHeader: false,
  // Next fetches the pictures that it makes smaller by itself. Only the app's own files, never an address of the API.
  images: { localPatterns: [{ pathname: '/_next/static/**' }] },
  reactStrictMode: true,
  // AGENTS.md is ours: without these two lines `next dev` writes its own rules into it.
  agentRules: false,
  experimental: { agentUpgrade: false as const },
  headers: () => Promise.resolve([{ source: '/:path*', headers: [...staticSecurityHeaders] }]),
  rewrites: () => Promise.resolve(apiRewrites(process.env)),
};
