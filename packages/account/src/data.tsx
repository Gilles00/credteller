'use client';

import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type Query,
  type QueryKey,
} from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

import type { Answer, Failure } from '@credteller/api-client';

import { signInFrom } from './sign-in-from.ts';

// The one place for what the app has from the API. A page asks with `useRead`, and shows `Loading` while there is no `data`,
// or `DidNotLoad` when there is an `error` instead. What was read once shows at once the next time, and is read anew behind it.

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

// It isn't theirs, or not any more. Any other error leaves on the screen what was read before.
const REFUSALS: readonly Failure['code'][] = [
  'NOT_SIGNED_IN',
  'NOT_ALLOWED',
  'NOT_CONFIRMED',
  'NOT_FOUND',
  'INVITATION_ENDED',
];

/** What was read before goes out of memory, so that a later error can't bring it back. */
function forget(error: Error, query: Query<unknown, unknown, unknown>): void {
  if (error instanceof Refused && REFUSALS.includes(error.failure.code))
    query.setState({ data: undefined, dataUpdatedAt: 0 });
}

/** Whatever was asked: who isn't signed in any more goes to sign in, and then back to where they were. */
function toSignIn(error: Error): void {
  if (error instanceof Refused && error.failure.code === 'NOT_SIGNED_IN') goToSignIn();
}

/** Loads the page anew, so that nothing of who was in stays in memory. */
export function goToSignIn(): void {
  window.location.replace(signInFrom(window.location.pathname + window.location.search));
}

const newClient = (): QueryClient =>
  new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        forget(error, query);
        toSignIn(error);
      },
    }),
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
  useEffect(() => {
    // Two windows side by side are never hidden, and someone else may have signed in with the other one.
    const comes = (): void => void client.invalidateQueries({ queryKey: ['me'] }, { cancelRefetch: false });
    window.addEventListener('focus', comes);
    return () => {
      window.removeEventListener('focus', comes);
    };
  }, [client]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Takes something out of memory after a change, so that the next page can't begin with what was true before it. */
export function useForget(): (key: QueryKey) => void {
  const client = useQueryClient();
  return (queryKey) => {
    client.removeQueries({ queryKey });
  };
}

export interface Read<T> {
  data: T | undefined;
  error: Refused | null;
  refetch: () => void;
}

/**
 * Reads something from the API: `useRead(['me'], (signal) => api('me', { signal }))`. With `keep: false` it goes out of memory
 * together with its page. With `again: false` it isn't read anew when someone comes back to the window.
 */
export function useRead<T>(
  key: QueryKey,
  ask: (signal: AbortSignal) => Promise<Answer<T>>,
  { keep = true, again = true }: { keep?: boolean; again?: boolean } = {},
): Read<T> {
  const { data, error, refetch } = useQuery<T, Refused>({
    queryKey: key,
    ...(keep ? {} : { gcTime: 0 }),
    ...(again ? {} : { staleTime: Infinity }),
    queryFn: async ({ signal }) => {
      const began = Date.now();
      const answer = await ask(signal);
      if (!answer.ok) throw new Refused(answer, Date.now() - began);
      return answer.data;
    },
  });
  return { data, error, refetch: () => void refetch() };
}

export interface ReadPages<T> {
  /** Those that were read until now. */
  pages: readonly T[] | undefined;
  error: Refused | null;
  /** Begins again, with what is new on top. */
  refetch: () => void;
  /** Reads the next one. Not there when this is everything. */
  more: (() => void) | undefined;
  readsMore: boolean;
}

/**
 * Reads a long list, one page after another: each answer has the mark of the next one. It isn't kept, and isn't read anew when
 * someone comes back to the window: that would read every page again.
 */
export function useReadPages<T extends { readonly next: string | null }>(
  key: QueryKey,
  ask: (after: string | undefined, signal: AbortSignal) => Promise<Answer<T>>,
): ReadPages<T> {
  const { data, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery<
    T,
    Refused,
    { pages: T[] },
    QueryKey,
    string | undefined
  >({
    queryKey: key,
    gcTime: 0,
    staleTime: Infinity,
    initialPageParam: undefined,
    getNextPageParam: ({ next }) => next ?? undefined,
    queryFn: async ({ pageParam, signal }) => {
      const began = Date.now();
      const answer = await ask(pageParam, signal);
      if (!answer.ok) throw new Refused(answer, Date.now() - began);
      return answer.data;
    },
  });
  return {
    pages: data?.pages,
    error,
    refetch: () => void refetch(),
    more: hasNextPage ? () => void fetchNextPage() : undefined,
    readsMore: isFetchingNextPage,
  };
}
