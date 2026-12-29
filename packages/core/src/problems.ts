// Tells the API that something broke in an app (POST /v1/problems). Only the kind of error and the places in our own built
// files are taken from it: never its words, an address or what someone typed (docs/architecture/jobs-and-services.md).

export type AppName = 'web' | 'lender' | 'console';

export interface Problem {
  readonly app: AppName;
  readonly side: 'browser' | 'server';
  readonly kind: string;
  readonly places: readonly { readonly file: string; readonly line: number; readonly column: number }[];
}

const KIND = /^[A-Za-z]{1,40}$/;
// The end of one line of a stack, as Chrome, Safari, Firefox and Node.js write it.
const PLACE =
  /\/(?:_next\/(static)|\.next\/(server|static))\/([A-Za-z0-9_~@./[\]-]+\.js)(?:\?[^\s:]*)?:(\d+):(\d+)\)?$/;
const MOST_PLACES = 20;
const LONGEST_FILE = 200;
const MOST_FROM_ONE_PAGE = 5;

function text(error: unknown, name: 'name' | 'message' | 'stack' | 'digest'): string {
  if (typeof error !== 'object' || error === null) return '';
  const value: unknown = Reflect.get(error, name);
  return typeof value === 'string' ? value : '';
}

export function problemFrom(error: unknown, app: AppName, side: Problem['side']): Problem {
  const name = text(error, 'name');
  const places: { file: string; line: number; column: number }[] = [];
  // Chrome and Node.js begin a stack with the kind of error and its words. Safari and Firefox don't: there the same words
  // further on belong to a place.
  const words = text(error, 'message');
  const stack = text(error, 'stack');
  const at = words === '' ? -1 : stack.indexOf(words);
  const start = at > 0 && /[@/\n]/.test(stack.slice(0, at)) ? -1 : at;
  for (const row of (start < 0 ? stack : stack.slice(start + words.length)).split('\n')) {
    const found = PLACE.exec(row.trim().replaceAll('%5B', '[').replaceAll('%5D', ']').replaceAll('%40', '@'));
    if (!found) continue;
    const file = `.next/${found[1] ?? found[2] ?? ''}/${found[3] ?? ''}`;
    const [line, column] = [Number(found[4]), Number(found[5])];
    // The API refuses all of it when one place is wrong, so a place that doesn't fit is left out.
    if (file.length > LONGEST_FILE || line < 1 || line > 10_000_000 || column < 1 || column > 100_000_000) continue;
    places.push({ file, line, column });
    if (places.length === MOST_PLACES) break;
  }
  return { app, side, kind: KIND.test(name) ? name : 'Other', places };
}

/** Called once, by an app's `instrumentation-client.ts`, before anything else runs in the browser. */
export function tellFromBrowser(app: AppName): void {
  const told = new Set<string>();
  const tell = (error: unknown): void => {
    try {
      // React's stand-in for an error on the server, which told it already.
      if (text(error, 'digest') !== '') return;
      const problem = problemFrom(error, app, 'browser');
      const body = JSON.stringify(problem);
      // Without a place of ours it is an extension of the browser, or nothing that we could find.
      if (problem.places.length === 0 || told.has(body) || told.size >= MOST_FROM_ONE_PAGE) return;
      told.add(body);
      void fetch('/api/v1/problems', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        credentials: 'omit',
        keepalive: true, // Also when the person leaves the page.
      }).catch(() => undefined);
    } catch {
      // A mistake in here must not become another one.
    }
  };
  window.addEventListener('error', (event) => {
    tell(event.error);
  });
  window.addEventListener('unhandledrejection', (event) => {
    tell(event.reason);
  });
}
