// Gives every page its own nonce. Next.js reads it from the request and puts it on its scripts and styles.
import { type NextRequest, NextResponse } from 'next/server';

import { contentSecurityPolicy, newNonce } from '@credteller/core/security';

export function proxy(request: NextRequest): NextResponse {
  const policy = contentSecurityPolicy(newNonce(), { dev: process.env.NODE_ENV === 'development' });
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = { matcher: ['/((?!api/v1/|_next/static|_next/image).*)'] };
