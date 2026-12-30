'use client';

import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
  type QueryKey,
} from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

import type { Answer, Failure } from '@credteller/api-client';

import { signInFrom } from './sign-in-from.ts';

// The one place for what the app has from the API. A page asks with `useRead`, and shows `Loading` while there is no `data`
// and `DidNotLoad` when there is an `error`. What was read once shows at once the next time, and is read anew behind it.

/** An answer that isn't what was asked for, as the library wants it: an error. */
export class Refused extends Error {
  readonly failure: Failure;
  /** After how many milliseconds it came. */
  readonly took: number;

  constructor(failure: Failure, took: number) {
    super(failure.code); // Never what was typed or read: an error can end up in a report.
    this.name = 'Refused';
    this.failure = failure;
    this.took = took;
  }
}

const MAY_PASS: readonly Failure['code'][] = ['NO_ANSWER', 'UNAVAILABLE'];
const mayPass = (error: Error): error is Refused => error instanceof Refused && MAY_PASS.includes(error.failure.code);

// Milliseconds. Who waited that long for nothing gets a button, and isn't left waiting for the next try.
const SLOW = 10_000;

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
        retry: (times, error: Error) => times < 2 && mayPass(error) && error.took < SLOW,
      },
      // Something that changes the books is only sent again by who did it, with the same key.
      mutations: { networkMode: 'always', retry: false },
    },
  });

// Whoever comes here isn't signed in, or not any more.
const SIGNED_OUT = /^\/(sign-in|forgot-password)(\/|$)/;

export function DataProvider({ children }: { children: ReactNode }): ReactNode {
  const [client] = useState(newClient);
  const path = usePathname();
  useEffect(() => {
    // The app itself can lead here, without loading anew. Nothing that was read stays for the next one at this browser.
    if (SIGNED_OUT.test(path)) client.clear();
  }, [client, path]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export interface Read<T> {
  data: T | undefined;
  error: Refused | null;
  refetch: () => void;
}

/** Reads something from the API: `useRead(['me'], (signal) => api('me', { signal }))`. */
export function useRead<T>(key: QueryKey, ask: (signal: AbortSignal) => Promise<Answer<T>>): Read<T> {
  const { data, error, refetch } = useQuery<T, Refused>({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const began = Date.now();
      const answer = await ask(signal);
      if (!answer.ok) throw new Refused(answer, Date.now() - began);
      return answer.data;
    },
  });
  return {
    // What was read before stays on the screen while nobody answers. A refusal takes it away: it may not be theirs any more.
    data: error && !mayPass(error) ? undefined : data,
    error,
    refetch: () => void refetch(),
  };
}
