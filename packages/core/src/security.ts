// The security headers of every web app. The policy has a new nonce for each request (each app's proxy.ts); the other
// headers never change (each app's next.config.ts).

const NONCE = /^[A-Za-z0-9+/]{22}==$/;

/** A new random value for one response. Only scripts and styles that carry it may run. */
export function newNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

export interface PolicyOptions {
  /** `next dev` only: React needs eval there. Never true in a build. */
  readonly dev?: boolean;
  /** Where this environment keeps its files (Supabase Storage), for pages that show or send photos. */
  readonly storageOrigin?: string;
}

export function contentSecurityPolicy(nonce: string, { dev = false, storageOrigin }: PolicyOptions = {}): string {
  if (!NONCE.test(nonce)) throw new Error('the nonce must be 128 bits of base64');
  if (storageOrigin !== undefined && new URL(storageOrigin).origin !== storageOrigin) {
    throw new Error('storageOrigin must be an origin, with no path');
  }
  const files = storageOrigin === undefined ? '' : ` ${storageOrigin}`;
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'nonce-${nonce}'`,
    `img-src 'self' data: blob:${files}`,
    "font-src 'self'",
    `connect-src 'self'${files}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export const staticSecurityHeaders: readonly { key: string; value: string }[] = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];
