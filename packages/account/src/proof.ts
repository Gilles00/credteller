'use client';

import { useSyncExternalStore } from 'react';

/** What proves an invitation stands after the #, which a browser never sends to a server. A newer link changes only that. */
export function useProof(): string | undefined {
  return useSyncExternalStore(
    (changed) => {
      window.addEventListener('hashchange', changed);
      return () => {
        window.removeEventListener('hashchange', changed);
      };
    },
    () => window.location.hash.slice(1),
    () => undefined, // The server doesn't know it.
  );
}
