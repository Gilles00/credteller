// Asks the API, and only what the contract has: the names, what they need and what they answer come from made.ts.
import { ADDRESSES, type Calls, type ErrorCode, ErrorCodeValues, type Problem } from './made.ts';

/** NO_ANSWER is the only code that isn't the API's own: no internet, or nobody answered in time. */
export type FailureCode = ErrorCode | 'NO_ANSWER';

export type Answer<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly code: FailureCode; readonly fields: NonNullable<Problem['fields']> };

type Name = keyof Calls;
export type Asks<N extends Name> = Omit<Calls[N], 'answer'> & { readonly signal?: AbortSignal };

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
}

const DEADLINE_MS = 30_000;

const failed = (code: FailureCode, fields: NonNullable<Problem['fields']> = {}) =>
  ({ ok: false, code, fields }) as const;

function known(code: unknown): code is ErrorCode {
  return ErrorCodeValues.some((value) => value === code);
}

/** The address under the API's own, or nothing when a value could lead to another address. */
export function addressOf(pattern: string, { path = {}, query = {} }: AnyAsks): string | undefined {
  // A browser reads `.` and `..` as a way to another folder, also when they are encoded.
  if (Object.values(path).some((value) => /^\.{0,2}$/.test(String(value)))) return undefined;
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
    return failed(known(code) ? code : 'INTERNAL', fields);
  }
  // Not from the API itself, but from something in front of it.
  return failed([502, 503, 504].includes(response.status) ? 'UNAVAILABLE' : 'INTERNAL');
}

/**
 * `base` is `/api/v1` in a browser, which only talks to its own app. On an app's server it is the API's own address, with
 * the visitor's signed headers.
 */
export function createApi(base: string, headers?: Headers): Api {
  const ask = async (name: Name, asks: AnyAsks = {}): Promise<Answer<unknown>> => {
    const [method, pattern] = ADDRESSES[name];
    const address = addressOf(pattern, asks);
    if (address === undefined) return failed('NOT_FOUND');
    const sent = new Headers(headers);
    if (asks.body !== undefined) sent.set('Content-Type', 'application/json');
    if (asks.key !== undefined) sent.set('Idempotency-Key', asks.key);
    const deadline = AbortSignal.timeout(DEADLINE_MS);
    try {
      return await read(
        await fetch(`${base}${address}`, {
          method,
          headers: sent,
          ...(asks.body === undefined ? {} : { body: JSON.stringify(asks.body) }),
          // Answers are about one person: nothing keeps them. And the API never sends anyone to another address.
          cache: 'no-store',
          redirect: 'error',
          signal: asks.signal ? AbortSignal.any([asks.signal, deadline]) : deadline,
        }),
      );
    } catch {
      return failed('NO_ANSWER');
    }
  };
  return ask as Api;
}
