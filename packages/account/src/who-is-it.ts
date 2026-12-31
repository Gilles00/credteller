'use client';

import type { Answer } from '@credteller/api-client';

import { useRead, type Read } from './data.tsx';

// Whom the app was loaded for, in this tab. It outlives what was read, so that a refusal in between hides nobody.
let loadedFor: string | undefined;

/**
 * Who is signed in. Read anew on each page, so that a change of a role works on the next tap. Every page of an app asks this
 * first: when it's someone else, the app loads anew, and nothing of who was here stays in memory.
 */
export function useWhoIsIt<T extends { id: string }>(ask: (signal: AbortSignal) => Promise<Answer<T>>): Read<T> {
  return useRead(['me'], async (signal) => {
    const answer = await ask(signal);
    if (!answer.ok) return answer;
    loadedFor ??= answer.data.id;
    if (loadedFor !== answer.data.id) {
      // They signed in with this browser, in another tab.
      // Blank first: a page with something to lose asks before it goes, and whoever stays then sees nothing of the other.
      document.documentElement.hidden = true;
      window.location.reload();
      return new Promise<never>(() => undefined);
    }
    return answer;
  });
}
