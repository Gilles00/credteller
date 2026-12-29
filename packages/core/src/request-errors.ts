// What an app's `instrumentation.ts` does with an error on its own server.
import type { AppName } from './problems.ts';

interface RequestContext {
  get: () => { waitUntil?: (work: Promise<unknown>) => void } | undefined;
}

/**
 * Next doesn't always wait for `onRequestError`, and Vercel stops a server once its answer is out. So the work is handed
 * to Vercel, in the way that Next itself does it and describes (its documentation of `after`, "serverless platforms").
 */
function finishFirst(work: Promise<void>): Promise<void> {
  const context = Reflect.get(globalThis, Symbol.for('@next/request-context')) as RequestContext | undefined;
  context?.get()?.waitUntil?.(work);
  return work;
}

export function tellRequestErrors(app: AppName) {
  return (error: unknown, request: { headers: Readonly<Record<string, string | string[] | undefined>> }) => {
    // Next also builds this for a runtime without Node.js, which we don't use.
    if (process.env.NEXT_RUNTIME !== 'nodejs') return Promise.resolve();
    return finishFirst(
      import('./problems-server.ts').then(({ tellFromServer }) =>
        tellFromServer(app, error, request.headers, process.env),
      ),
    );
  };
}
