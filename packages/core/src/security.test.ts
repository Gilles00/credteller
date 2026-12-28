import { describe, expect, it } from 'vitest';

import { contentSecurityPolicy, newNonce } from './security.ts';

describe('the page policy', () => {
  it('uses a new nonce each time', () => {
    expect(new Set(Array.from({ length: 100 }, newNonce)).size).toBe(100);
  });

  it('never allows inline scripts, other sites or framing', () => {
    const policy = contentSecurityPolicy(newNonce());
    expect(policy).not.toContain('unsafe-');
    expect(policy).not.toContain('https:');
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("object-src 'none'");
  });

  it('allows eval in development only', () => {
    expect(contentSecurityPolicy(newNonce(), { dev: true })).toContain("'unsafe-eval'");
  });

  it('adds the storage address for pictures and sending files, and nothing else', () => {
    const policy = contentSecurityPolicy(newNonce(), { storageOrigin: 'https://files.example.test' });
    const withFiles = policy.split('; ').filter((part) => part.includes('files.example.test'));
    expect(withFiles.map((part) => part.split(' ')[0])).toEqual(['img-src', 'connect-src']);
    expect(() => contentSecurityPolicy(newNonce(), { storageOrigin: 'https://x.test/a; script-src *' })).toThrow();
  });

  it('refuses a nonce that could change the policy', () => {
    for (const bad of ['', 'abc', "'; script-src *"]) expect(() => contentSecurityPolicy(bad)).toThrow('nonce');
  });
});
