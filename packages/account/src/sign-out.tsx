'use client';

import { usePathname } from 'next/navigation';
import { createContext, useContext, useState, type ReactNode } from 'react';

import type { Answer } from '@credteller/api-client';

import type { Trouble } from './trouble.tsx';
import { useOneAtATime } from './waiting.ts';

interface SignOut {
  busy: boolean;
  trouble: Trouble | undefined;
  signOut: () => void;
}

// Whatever went wrong: without an answer nobody knows, and with one they are still in.
const MAY_BE_IN = {
  title: 'You may still be signed in',
  text: "Signing out didn't work. Try again before you leave.",
};

const Context = createContext<SignOut | undefined>(undefined);

/** Signs out at this browser. It stands around all pages, so that a failure shows also after someone opened another one. */
export function SignOutProvider({
  ask,
  children,
}: {
  ask: () => Promise<Answer<unknown>>;
  children: ReactNode;
}): ReactNode {
  const [busy, run] = useOneAtATime();
  const [failed, setFailed] = useState<{ trouble: Trouble; on: string }>();
  const path = usePathname();
  const signOut = (): void => {
    run(async () => {
      setFailed(undefined); // So that the same words are read out again.
      const answer = await ask();
      if (!answer.ok && answer.code !== 'NOT_SIGNED_IN') {
        // Without a time, because these words stay true when the time is over.
        const trouble = { code: answer.code, until: undefined, words: MAY_BE_IN };
        setFailed({ trouble, on: window.location.pathname });
        return undefined;
      }
      // Loads the page anew, so that nothing of who was in stays in memory. The next one doesn't start where they were.
      window.location.replace('/sign-in');
      return 'leaving';
    });
  };
  const trouble = failed?.on === path ? failed.trouble : undefined;
  return <Context value={{ busy, trouble, signOut }}>{children}</Context>;
}

export function useSignOut(): SignOut {
  const found = useContext(Context);
  if (!found) throw new Error('useSignOut needs a SignOutProvider around it');
  return found;
}
