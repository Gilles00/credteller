import { describe, expect, it } from 'vitest';

import { originFrom, refuseUnknownPublicNames } from './env.ts';
import { apiRewrites } from './next.ts';

describe('settings', () => {
  it('takes an https address with no path, or this machine', () => {
    expect(originFrom({ A: 'https://api.example.test' }, 'A')).toBe('https://api.example.test');
    expect(originFrom({ A: 'http://127.0.0.1:8000' }, 'A')).toBe('http://127.0.0.1:8000');
  });

  it('refuses anything else, without repeating the value', () => {
    for (const value of [undefined, '', 'nothing', 'http://api.example.test', 'https://user:secret@api.example.test']) {
      expect(() => originFrom({ A: value }, 'A')).toThrow(/^A (is not set|must be)/);
    }
    expect(() => originFrom({ A: 'https://user:secret@x.test/' }, 'A')).toThrow(/^(?!.*secret)/);
  });

  it('refuses a public variable that is not on the list', () => {
    expect(() => {
      refuseUnknownPublicNames({ NEXT_PUBLIC_DATABASE_URL: 'x' });
    }).toThrow('NEXT_PUBLIC_DATABASE_URL');
  });

  it('lets only the one public variable through that Vercel always adds', () => {
    const names = { NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG: '{}' };
    expect(() => {
      refuseUnknownPublicNames(names);
    }).not.toThrow();
    expect(() => {
      refuseUnknownPublicNames({ ...names, NEXT_PUBLIC_VERCEL_GIT_COMMIT_AUTHOR_NAME: 'x' });
    }).toThrow(/: NEXT_PUBLIC_VERCEL_GIT_COMMIT_AUTHOR_NAME$/);
  });

  it('stops a build for an API on the internet without the key for the visitor’s address', () => {
    expect(() => apiRewrites({ API_ORIGIN: 'https://api.example.test' })).toThrow('VISITOR_SIGNING_KEY');
  });

  it('passes only /api/v1 on to the API', () => {
    expect(apiRewrites({ API_ORIGIN: 'https://api.example.test', VISITOR_SIGNING_KEY: 'k'.repeat(32) })).toEqual([
      { source: '/api/v1/:path*', destination: 'https://api.example.test/v1/:path*' },
    ]);
  });
});
