import { describe, expect, it } from 'vitest';

import { ownAddress } from './own-address.ts';

describe('where someone goes on after signing in', () => {
  it('is the page they came from', () => {
    expect(ownAddress('/loans/7?late=yes#top')).toBe('/loans/7?late=yes');
    expect(ownAddress('/sign-ins')).toBe('/sign-ins');
  });

  it('is never another site', () => {
    for (const asked of [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '/\t/evil.example',
      '/x/..//evil.example',
      '/.//evil.example',
      '/x/..\\\\evil.example',
      ' /loans',
      'javascript:alert(1)',
      'loans',
      '//',
      '',
      undefined,
    ]) {
      expect(ownAddress(asked), asked).toBe('/');
    }
  });

  it('isn’t signing in again, nor the API', () => {
    for (const asked of ['/sign-in', '/sign-in/link', '/x/../sign-in?back=/', '/forgot-password', '/api/v1/me']) {
      expect(ownAddress(asked), asked).toBe('/');
    }
  });
});
