'use client';

import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
  type QueryKey,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import type { Answer, Failure } from '@credteller/api-client';

import { signInFrom } from './sign-in-from.ts';

// The one place for what the app has from the API. A page asks with `useRead`, and shows `Loading` while there is no `data`
// and `DidNotLoad` when there is an `error`. What was read once shows at once the next time, and is read anew behind it.

/** An answer that isn't what was asked for, as the library wants it: an error. */
export class Refused extends Error {
  readonly failure: Failure;

  constructor(failure: Failure) {
    super(failure.code); // Never what was typed or read: an error can end up in a report.
    this.name = 'Refused';
    this.failure = failure;
  }
}

const MAY_PASS: readonly Failure['code'][] = ['NO_ANSWER', 'UNAVAILABLE'];

/** Whatever was asked: who isn't signed in any more goes to sign in, and then back to where they were. */
function toSignIn(error: Error): void {
  if (!(error instanceof Refused) || error.failure.code !== 'NOT_SIGNED_IN') return;
  // Loads the page anew, so that nothing of who was in stays in memory.
  window.location.replace(signInFrom(window.location.pathname + window.location.search));
}

const newClient = (): QueryClient =>
  new QueryClient({
    queryCache: new QueryCache({ onError: toSignIn }),
    mutationCache: new MutationCache({ onError: toSignIn }),
    defaultOptions: {
      queries: {
        // Asks also when the browser thinks that there is no internet: it is often wrong, and then NO_ANSWER says so.
        networkMode: 'always',
        retry: (times, error) => times < 2 && error instanceof Refused && MAY_PASS.includes(error.failure.code),
      },
      // Something that changes the books is only sent again by who did it, with the same key.
      mutations: { networkMode: 'always', retry: false },
    },
  });

export function DataProvider({ children }: { children: ReactNode }): ReactNode {
  const [client] = useState(newClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Reads something from the API: `useRead(['me'], (signal) => api('me', { signal }))`. */
export function useRead<T>(
  key: QueryKey,
  ask: (signal: AbortSignal) => Promise<Answer<T>>,
): UseQueryResult<T, Refused> {
  return useQuery<T, Refused>({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const answer = await ask(signal);
      if (!answer.ok) throw new Refused(answer);
      return answer.data;
    },
  });
}
