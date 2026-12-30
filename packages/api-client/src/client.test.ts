import { afterEach, describe, expect, it, vi } from 'vitest';

import { addressOf, createApi } from './client.ts';
import type { Calls } from './made.ts';

const HEALTH = { status: 'ok', environment: 'test', version: 'abc', database: 'ok' };
const PROBLEM = { app: 'web', side: 'browser', kind: 'TypeError', places: [] } as const;

function answers(status: number, body: string | null, type: string, headers: Record<string, string> = {}) {
  const asked = vi.fn<(address: string, init: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(new Response(body, { status, headers: { 'Content-Type': type, ...headers } })),
  );
  vi.stubGlobal('fetch', asked);
  return asked;
}

const problem = (status: number, body: object) => answers(status, JSON.stringify(body), 'application/problem+json');

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a call', () => {
  const api = createApi('/api/v1');

  it('goes to the address of its name, and gives what the API said', async () => {
    const asked = answers(200, JSON.stringify(HEALTH), 'application/json');
    expect(await api('health')).toEqual({ ok: true, data: HEALTH });
    expect(asked.mock.calls[0]?.[0]).toBe('/api/v1/health');
    expect(asked.mock.calls[0]?.[1]).toMatchObject({ method: 'GET', cache: 'no-store', redirect: 'error' });
  });

  it('goes on when the page closes, only when it was asked to', async () => {
    const asked = answers(204, null, 'text/plain');
    await api('signInForget', { keepalive: true });
    await api('signOut');
    expect(asked.mock.calls.map(([, sent]) => sent?.keepalive)).toEqual([true, false]);
  });

  it('sends its body as JSON, with the headers of the app’s server', async () => {
    const asked = answers(204, null, 'text/plain');
    const server = createApi('https://api.example/v1', new Headers({ 'x-credteller-visitor': 'signed' }));
    expect(await server('tellProblem', { body: PROBLEM })).toEqual({ ok: true, data: undefined });
    const { method, body, headers } = asked.mock.calls[0]?.[1] ?? {};
    expect([method, body]).toEqual(['POST', JSON.stringify(PROBLEM)]);
    expect(Object.fromEntries(headers as Headers)).toEqual({
      'content-type': 'application/json',
      'x-credteller-visitor': 'signed',
    });
  });

  it('can’t ask for something that the contract doesn’t have', () => {
    answers(204, null, 'text/plain');
    // @ts-expect-error There is no such call.
    expect(() => api('everyBorrower')).toBeTypeOf('function');
    // @ts-expect-error An app's server says for whom it asks.
    expect(() => createApi('https://api.example/v1')).toBeTypeOf('function');
    // @ts-expect-error A problem needs a body.
    expect(() => api('tellProblem')).toBeTypeOf('function');
    // @ts-expect-error And one with every field.
    expect(() => api('tellProblem', { body: { app: 'web' } })).toBeTypeOf('function');
    // @ts-expect-error The health of the API has no such field.
    const field: keyof Calls['health']['answer'] = 'borrowers';
    expect(field).toBe('borrowers');
  });
});

describe('what a call needs besides its body', () => {
  it('is sent: the key that makes sending twice safe', async () => {
    const asked = answers(204, null, 'text/plain');
    // No call of the contract has a key yet.
    const api = createApi('/api/v1') as unknown as (name: string, asks: object) => Promise<unknown>;
    await api('tellProblem', { body: PROBLEM, key: '0b7c' });
    expect(new Headers(asked.mock.calls[0]?.[1].headers).get('Idempotency-Key')).toBe('0b7c');
  });

  it('is a way to stop it, and it stops by itself after half a minute', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      (_: string, { signal }: RequestInit) =>
        new Promise((_done, stopped) => {
          if (signal?.aborted) stopped(new Error('before'));
          signal?.addEventListener('abort', () => {
            stopped(new Error('meanwhile'));
          });
        }),
    );
    const api = createApi('/api/v1');
    const ended = vi.fn();
    expect(await api('health', { signal: AbortSignal.abort() })).toMatchObject({ code: 'NO_ANSWER' });
    const caller = new AbortController();
    const stopped = api('health', { signal: caller.signal });
    caller.abort();
    expect(await stopped).toMatchObject({ code: 'NO_ANSWER' });
    void api('health').then(ended);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ code: 'NO_ANSWER' }));
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('what goes wrong', () => {
  const api = createApi('/api/v1');

  it('has the API’s code, and what to change', async () => {
    problem(422, { title: 'x', status: 422, code: 'VALIDATION_FAILED', fields: { kind: ['Wrong'] } });
    expect(await api('health')).toEqual({ ok: false, code: 'VALIDATION_FAILED', fields: { kind: ['Wrong'] } });
  });

  it('is INTERNAL with a code that this app doesn’t know, or without one', async () => {
    for (const body of [{ code: 'NEW_IN_2028' }, { code: 7 }, { code: 'toString' }, {}]) {
      problem(400, body);
      expect(await api('health')).toEqual({ ok: false, code: 'INTERNAL', fields: {} });
    }
    answers(200, '<h1>Welcome to the hotel</h1>', 'text/html');
    expect(await api('health')).toMatchObject({ code: 'INTERNAL' });
  });

  it('has the code of its number when something in front of the API says so', async () => {
    for (const [status, code] of [
      [413, 'TOO_LARGE'],
      [429, 'TOO_MANY_REQUESTS'],
      [502, 'UNAVAILABLE'],
      [500, 'INTERNAL'],
    ] as const) {
      answers(status, 'Not from Django', 'text/plain');
      expect(await api('health')).toMatchObject({ code });
    }
  });

  it('says how long to wait, when that is a number of seconds', async () => {
    const late = JSON.stringify({ title: 'x', status: 429, code: 'LOCKED' });
    for (const [said, wait] of [
      ['41', 41],
      ['86400', 86_400],
      ['86401', undefined],
      ['1e300', undefined],
      ['0x10', undefined],
      ['1.5', undefined],
      ['-5', undefined],
      ['0', undefined],
      ['Wed, 30 Dec 2026 09:00:00 GMT', undefined],
    ] as const) {
      answers(429, late, 'application/problem+json', { 'Retry-After': said });
      expect(await api('health')).toStrictEqual({ ok: false, code: 'LOCKED', fields: {}, wait });
      answers(429, 'Not from Django', 'text/plain', { 'Retry-After': said });
      expect(await api('health')).toStrictEqual({ ok: false, code: 'TOO_MANY_REQUESTS', fields: {}, wait });
    }
  });

  it('is NO_ANSWER without internet, and with half an answer', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    expect(await api('health')).toMatchObject({ code: 'NO_ANSWER' });
    answers(200, '{"status":', 'application/json');
    expect(await api('health')).toMatchObject({ code: 'NO_ANSWER' });
  });
});

describe('an address', () => {
  it('has its parts and its search written safely', () => {
    expect(addressOf('/loans/{loan}/x/{n}', { path: { loan: 'a&b?c', n: 3 } })).toBe('/loans/a%26b%3Fc/x/3');
    expect(addressOf('/loans', { query: { q: 'a&b', late: true, tag: ['x', 'y'], none: undefined } })).toBe(
      '/loans?q=a%26b&late=true&tag=x&tag=y',
    );
  });

  it('never leads to another address', () => {
    for (const loan of ['', '.', '..', '7/cancel', '..\\x', '\uD800'])
      expect(addressOf('/loans/{loan}', { path: { loan } })).toBeUndefined();
  });
});
