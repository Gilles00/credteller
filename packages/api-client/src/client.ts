// Asks the API, and only what the contract has: the names, what they need and what they answer come from made.ts.
import { ADDRESSES, type Calls, type ErrorCode, ErrorCodeValues, type Problem } from './made.ts';

/** NO_ANSWER is the only code that isn't the API's own: no internet, or nobody answered in time. */
export type FailureCode = ErrorCode | 'NO_ANSWER';

export type Answer<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly code: FailureCode;
      readonly fields: NonNullable<Problem['fields']>;
      /** How many seconds to wait before asking again, when the API says so. */
      readonly wait: number | undefined;
    };

export type Failure = Extract<Answer<never>, { ok: false }>;

type Name = keyof Calls;
export type Asks<N extends Name> = Omit<Calls[N], 'answer'> & {
  readonly signal?: AbortSignal;
  /** Sent also when the page closes at that moment. Nobody hears the answer then. */
  readonly keepalive?: boolean;
};

/** Never throws: what goes wrong is an answer too, so that a page can't forget it. */
export type Api = <N extends Name>(
  name: N,
  // What a call needs can't be left out. A call that needs nothing takes the name only.
  ...asks: { readonly signal?: AbortSignal } extends Asks<N> ? [asks?: Asks<N>] : [asks: Asks<N>]
) => Promise<Answer<Calls[N]['answer']>>;

type Value = string | number | boolean;

/** Everything that any call may need. */
interface AnyAsks {
  readonly path?: Readonly<Record<string, string | number>>;
  readonly query?: Readonly<Record<string, Value | readonly Value[] | undefined>>;
  readonly body?: unknown;
  readonly key?: string;
  readonly signal?: AbortSignal;
  readonly keepalive?: boolean;
}

const DEADLINE_MS = 30_000;

const IN_FRONT: Readonly<Record<number, ErrorCode>> = {
  413: 'TOO_LARGE',
  429: 'TOO_MANY_REQUESTS',
  502: 'UNAVAILABLE',
  503: 'UNAVAILABLE',
  504: 'UNAVAILABLE',
};

const failed = (code: FailureCode, fields: NonNullable<Problem['fields']> = {}, wait?: number): Failure => ({
  ok: false,
  code,
  fields,
  wait,
});

function known(code: unknown): code is ErrorCode {
  return ErrorCodeValues.some((value) => value === code);
}

const LONGEST_WAIT = 86_400; // No limit of the API is longer than a day.

/** Something in front of the API may write a date there, or anything else. That isn't used. */
function waitIn(response: Response): number | undefined {
  const said = response.headers.get('Retry-After') ?? '';
  const seconds = /^\d{1,5}$/.test(said) ? Number(said) : 0;
  return seconds > 0 && seconds <= LONGEST_WAIT ? seconds : undefined;
}

/** The address under the API's own, or nothing when a value could lead to another address. */
export function addressOf(pattern: string, { path = {}, query = {} }: AnyAsks): string | undefined {
  // A browser reads `.` and `..` as a way to another folder, and Django reads a slash as a slash, also when they are
  // encoded. Half a letter can't be encoded.
  const strange = (value: string) => /^\.{0,2}$|[/\\]/.test(value) || !value.isWellFormed();
  if (Object.values(path).some((value) => strange(String(value)))) return undefined;
  const address = pattern.replaceAll(/\{([^}]+)\}/g, (_, name: string) => encodeURIComponent(String(path[name])));
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    for (const one of [value ?? []].flat()) search.append(name, String(one));
  }
  return search.size > 0 ? `${address}?${search.toString()}` : address;
}

async function read(response: Response): Promise<Answer<unknown>> {
  if (response.status === 204) return { ok: true, data: undefined };
  const type = response.headers.get('Content-Type')?.split(';')[0]?.trim();
  if (response.ok) {
    return type === 'application/json' ? { ok: true, data: await response.json() } : failed('INTERNAL');
  }
  if (type === 'application/problem+json') {
    const { code, fields } = (await response.json()) as Partial<Problem>;
    // An app that was opened yesterday can meet a code that is new today.
    return failed(known(code) ? code : 'INTERNAL', fields, waitIn(response));
  }
  // Not from the API itself, but from something in front of it.
  return failed(IN_FRONT[response.status] ?? 'INTERNAL', {}, waitIn(response));
}

/**
 * `base` is `/api/v1` in a browser, which only talks to its own app. On an app's server it is the API's own address, with
 * the visitor's signed headers (packages/core/src/visitor.ts): without them all visitors would share one limit.
 */
export function createApi(base: '/api/v1'): Api;
export function createApi(base: string, headers: Headers): Api;
export function createApi(base: string, headers?: Headers): Api {
  const ask = async (name: Name, asks: AnyAsks = {}): Promise<Answer<unknown>> => {
    const [method, pattern] = ADDRESSES[name];
    // Not AbortSignal.any: a phone from 2023 doesn't have it.
    const stop = new AbortController();
    const end = () => {
      stop.abort();
    };
    const deadline = setTimeout(end, DEADLINE_MS);
    asks.signal?.addEventListener('abort', end);
    if (asks.signal?.aborted) end();
    try {
      const address = addressOf(pattern, asks);
      if (address === undefined) return failed('NOT_FOUND');
      const sent = new Headers(headers);
      if (asks.body !== undefined) sent.set('Content-Type', 'application/json');
      if (asks.key !== undefined) sent.set('Idempotency-Key', asks.key);
      const response = await fetch(`${base}${address}`, {
        method,
        headers: sent,
        ...(asks.body === undefined ? {} : { body: JSON.stringify(asks.body) }),
        // Answers are about one person: nothing keeps them. And the API never sends anyone to another address.
        cache: 'no-store',
        redirect: 'error',
        signal: stop.signal,
        keepalive: asks.keepalive ?? false,
      });
      return await read(response);
    } catch {
      return failed('NO_ANSWER');
    } finally {
      clearTimeout(deadline);
      asks.signal?.removeEventListener('abort', end);
    }
  };
  return ask as Api;
}
