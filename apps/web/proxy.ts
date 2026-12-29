// Gives every page its own nonce. Next.js reads it from the request and puts it on its scripts and styles. And tells the
// API which visitor a request came from.
import { type NextRequest, NextResponse } from 'next/server';

import { contentSecurityPolicy, newNonce } from '@credteller/core/security';
import { withVisitor } from '@credteller/core/visitor';

export function proxy(request: NextRequest): NextResponse {
  const headers = withVisitor(request.headers, process.env);
  // The API's own answers have a policy of their own.
  if (request.nextUrl.pathname.startsWith('/api/v1/')) return NextResponse.next({ request: { headers } });
  const policy = contentSecurityPolicy(newNonce(), { dev: process.env.NODE_ENV === 'development' });
  headers.set('Content-Security-Policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = { matcher: ['/((?!_next/static|_next/image).*)'] };
