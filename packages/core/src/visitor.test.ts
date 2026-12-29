import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { checkVisitorKey, withVisitor } from './visitor.ts';

const HEADER = 'X-CredTeller-Visitor';
const environment = { VISITOR_SIGNING_KEY: 'made-up-key-for-the-tests-of-both-sides' };
const now = 1_800_000_000_999;

describe('the visitor’s address', () => {
  it('is signed the way the API expects', () => {
    // The same example is in apps/api/tests/test_visitor.py.
    const signed = withVisitor(new Headers({ 'X-Forwarded-For': '203.0.113.9' }), environment, now);
    expect(signed.get(HEADER)).toBe(
      '1800000000;203.0.113.9;d5455351161ad49865f4a1ac3a986c56384b0ad9d9f8369d3bc093c2ca6f48bf',
    );
  });

  it('is never what the visitor wrote in our own header', () => {
    const forged = { [HEADER]: '1800000000;192.0.2.1;abc' };
    expect(withVisitor(new Headers(forged), environment, now).has(HEADER)).toBe(false);
    expect(withVisitor(new Headers({ ...forged, 'X-Forwarded-For': '203.0.113.9' }), {}, now).has(HEADER)).toBe(false);
    const both = withVisitor(new Headers({ ...forged, 'X-Forwarded-For': '203.0.113.9' }), environment, now);
    expect(both.get(HEADER)).toContain(';203.0.113.9;');
  });

  it('can not be covered by a name with an underscore', () => {
    const names = ['x_credteller_visitor', 'X-CredTeller_Visitor', 'x_forwarded_for'];
    const headers = new Headers([...names.map((name): [string, string] => [name, 'forged']), ['Accept', '*/*']]);
    expect([...withVisitor(headers, environment, now).keys()]).toEqual(['accept']);
  });

  it('is left out when it is not one address', () => {
    for (const value of ['', 'nothing', '203.0.113.9, 192.0.2.1', '203.0.113.9;192.0.2.1']) {
      expect(withVisitor(new Headers({ 'X-Forwarded-For': value }), environment, now).has(HEADER)).toBe(false);
    }
  });

  it('keeps the other headers, and does not change the ones it got', () => {
    const headers = new Headers({ 'X-Forwarded-For': '2001:db8::1', 'Idempotency-Key': 'k' });
    expect(withVisitor(headers, environment, now).get('Idempotency-Key')).toBe('k');
    expect(headers.has(HEADER)).toBe(false);
  });
});

describe('the three apps', () => {
  it('have the same proxy, so what the lender app’s browser test proves is true for all', () => {
    const proxy = (app: string) => readFileSync(new URL(`../../../apps/${app}/proxy.ts`, import.meta.url), 'utf8');
    expect(proxy('lender')).toContain('withVisitor(request.headers');
    expect(proxy('web')).toBe(proxy('lender'));
    expect(proxy('console')).toBe(proxy('lender'));
  });
});

describe('the key', () => {
  it('stops a build on Vercel when it is missing or short, without repeating it', () => {
    expect(() => {
      checkVisitorKey({ API_ORIGIN: 'https://api.example.test' });
    }).toThrow('VISITOR_SIGNING_KEY is not set');
    expect(() => {
      checkVisitorKey({ VISITOR_SIGNING_KEY: 'too-short' });
    }).toThrow(/^(?!.*too-short).*at least 32/);
  });

  it('is not needed on a developer’s computer', () => {
    expect(() => {
      checkVisitorKey({ API_ORIGIN: 'http://127.0.0.1:8000' });
      checkVisitorKey({ ...environment, API_ORIGIN: 'https://api.example.test' });
    }).not.toThrow();
  });
});
