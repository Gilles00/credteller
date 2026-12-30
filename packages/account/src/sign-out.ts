'use client';

import { useState } from 'react';

import type { Answer } from '@credteller/api-client';

import { troubleOf, type Trouble } from './trouble.tsx';
import { useOneAtATime } from './waiting.ts';

/** Signs out at this browser. What went wrong is there to show, because then they are still in. */
export function useSignOut(ask: () => Promise<Answer<unknown>>): {
  busy: boolean;
  trouble: Trouble | undefined;
  signOut: () => void;
} {
  const [busy, run] = useOneAtATime();
  const [trouble, setTrouble] = useState<Trouble>();
  const signOut = (): void => {
    run(async () => {
      const answer = await ask();
      if (!answer.ok && answer.code !== 'NOT_SIGNED_IN') {
        setTrouble(troubleOf(answer));
        return undefined;
      }
      // Loads the page anew, so that nothing of who was in stays in memory. The next one doesn't start where they were.
      window.location.replace('/sign-in');
      return 'leaving';
    });
  };
  return { busy, trouble, signOut };
}
