import { afterEach, describe, expect, it, vi } from 'vitest';

import { tellFromServer } from './problems-server.ts';
import { type AppName, problemFrom, tellFromBrowser } from './problems.ts';

const PRIVATE = ['Nakato', 'CM93022103XYZK', '0772123456'];

function broken(stack: string, message = 'Nakato CM93022103XYZK owes 0772123456', name = 'TypeError'): Error {
  const error = new Error(message);
  error.name = name;
  error.stack = stack.replace('WORDS', message);
  return error;
}

const CHROME = `TypeError: WORDS
    at pay (https://app.example.test/_next/static/chunks/0a1b.js:1:2044)
    at https://app.example.test/_next/static/chunks/app/%5B%5B...path%5D%5D/page.js?dpl=1:3:9
    at chrome-extension://abc/content.js:1:1
    at https://app.example.test/borrowers/Nakato?phone=0772123456:7:1`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('what is taken from an error', () => {
  it('is its kind and the places in our own files, and nothing else', () => {
    const problem = problemFrom(broken(CHROME), 'lender', 'browser');
    expect(problem).toEqual({
      app: 'lender',
      side: 'browser',
      kind: 'TypeError',
      places: [
        { file: '.next/static/chunks/0a1b.js', line: 1, column: 2044 },
        { file: '.next/static/chunks/app/[[...path]]/page.js', line: 3, column: 9 },
      ],
    });
  });

  it('is the same from Safari and from the server', () => {
    const safari = broken('pay@https://app.example.test/_next/static/chunks/0a1b.js:1:2044\n@[native code]');
    expect(problemFrom(safari, 'web', 'browser').places).toEqual([
      { file: '.next/static/chunks/0a1b.js', line: 1, column: 2044 },
    ]);
    const server = broken(
      'TypeError: WORDS\n    at x (/var/task/apps/web/.next/server/chunks/ssr/a_@edge_1.js:2:7)\n    at node:internal/y:1:1',
    );
    expect(problemFrom(server, 'web', 'server').places).toEqual([
      { file: '.next/server/chunks/ssr/a_@edge_1.js', line: 2, column: 7 },
    ]);
  });

  it('keeps every place in Safari, also when a word of the error is in one', () => {
    const stack =
      'a@https://app.example.test/_next/static/chunks/a.js:1:2\nb@https://app.example.test/_next/static/chunks/b.js:1:3';
    for (const words of ['chunks', 'static', 'a']) {
      expect(problemFrom(broken(stack, words), 'web', 'browser').places).toHaveLength(2);
    }
  });

  it('is never something that the error says, also when it looks like a place', () => {
    const words = 'no\n    at /_next/static/Nakato/0772123456.js:1:1\nCM93022103XYZK';
    const problem = problemFrom(
      broken('Error: WORDS\n    at /x/_next/static/a.js:1:2', words, 'Nakato 1'),
      'web',
      'browser',
    );
    expect(problem).toMatchObject({ kind: 'Other', places: [{ file: '.next/static/a.js' }] });
    for (const word of PRIVATE) expect(JSON.stringify(problem)).not.toContain(word);
  });

  it('leaves out a place that the API would refuse', () => {
    const rows = [
      `/_next/static/${'a'.repeat(200)}.js:1:1`,
      '/_next/static/a.js:0:1',
      '/_next/static/a.js:1:999999999',
    ];
    expect(problemFrom(broken(rows.join('\n')), 'web', 'browser').places).toEqual([]);
    const long = Array.from({ length: 30 }, (_, n) => `/_next/static/a.js:1:${String(n + 1)}`).join('\n');
    expect(problemFrom(broken(long), 'web', 'browser').places).toHaveLength(20);
  });

  it('copes with whatever was thrown', () => {
    for (const thrown of [undefined, null, 'Nakato', 5, {}, { name: 7, stack: [] }]) {
      expect(problemFrom(thrown, 'web', 'browser')).toEqual({ app: 'web', side: 'browser', kind: 'Other', places: [] });
    }
  });
});

describe('the browser', () => {
  function open(): { page: EventTarget; sent: ReturnType<typeof vi.fn> } {
    const page = new EventTarget();
    const sent = vi.fn(() => Promise.reject(new TypeError('no internet')));
    vi.stubGlobal('window', page);
    vi.stubGlobal('fetch', sent);
    tellFromBrowser('lender');
    return { page, sent };
  }
  const error = (what: unknown): Event => Object.assign(new Event('error'), { error: what });

  it('tells its own app, once for each problem and five times at most', () => {
    const { page, sent } = open();
    page.dispatchEvent(error(broken(CHROME)));
    page.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: broken(CHROME) }));
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledWith(
      '/api/v1/problems',
      expect.objectContaining({ method: 'POST', credentials: 'omit' }),
    );
    for (let n = 1; n < 9; n++) page.dispatchEvent(error(broken(`/_next/static/a.js:1:${String(n)}`)));
    expect(sent).toHaveBeenCalledTimes(5);
  });

  it('says nothing about what isn’t ours', () => {
    const { page, sent } = open();
    page.dispatchEvent(error(broken('TypeError: WORDS\n    at chrome-extension://abc/content.js:1:1')));
    page.dispatchEvent(error(null));
    page.dispatchEvent(error(Object.assign(broken(CHROME), { digest: '4129652200' })));
    expect(sent).not.toHaveBeenCalled();
  });
});

describe('the server', () => {
  const environment = {
    API_ORIGIN: 'https://api.example.test',
    VISITOR_SIGNING_KEY: 'made-up-key-for-the-tests-of-both-sides',
  };

  it('tells the API, with the visitor’s signed address and none of the other headers', async () => {
    const sent = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal('fetch', sent);
    const headers = { 'x-forwarded-for': '203.0.113.9', cookie: 'session=Nakato', 'x-credteller-visitor': 'forged' };
    await tellFromServer('console', broken(CHROME), headers, environment);
    const [address, options] = sent.mock.calls[0] ?? [];
    expect(address).toBe('https://api.example.test/v1/problems');
    const given = new Headers(options?.headers);
    expect([...given.keys()]).toEqual(['content-type', 'x-credteller-visitor']);
    expect(given.get('x-credteller-visitor')).toMatch(/^\d+;203\.0\.113\.9;[0-9a-f]{64}$/);
    expect(options?.body).toBe(JSON.stringify(problemFrom(broken(CHROME), 'console', 'server')));
  });

  it.each(['web', 'lender', 'console'])('of %s hands the work to Vercel before anything else', async (app) => {
    const sent = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 204 })));
    const handed: Promise<unknown>[] = [];
    vi.stubGlobal('fetch', sent);
    vi.stubGlobal(Symbol.for('@next/request-context'), {
      get: () => ({ waitUntil: (work: Promise<unknown>) => handed.push(work) }),
    });
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('API_ORIGIN', 'https://api.example.test');
    const file = new URL(`../../../apps/${app}/instrumentation.ts`, import.meta.url).pathname;
    const { onRequestError } = (await import(/* @vite-ignore */ file)) as {
      onRequestError: (error: unknown, request: { headers: Record<string, string> }) => Promise<void>;
    };
    const work = onRequestError(broken(CHROME), { headers: {} });
    expect(handed, 'at once, and not after the first wait').toHaveLength(1);
    await handed[0];
    expect(sent.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(problemFrom(broken(CHROME), app as AppName, 'server')));
    await work;
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    await onRequestError(broken(CHROME), { headers: {} });
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('never makes it worse', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('away')));
    await expect(tellFromServer('web', broken(CHROME), {}, environment)).resolves.toBeUndefined();
    await expect(tellFromServer('web', null, {}, {})).resolves.toBeUndefined();
  });
});
