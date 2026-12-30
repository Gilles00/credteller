'use client';

import type { ReactNode } from 'react';

import type { Failure } from '@credteller/api-client';
import { wordsFor } from '@credteller/core/words';
import { Banner } from '@credteller/ui';

import { clock, useSecondsLeft } from './waiting.ts';

/** What went wrong, and until when there is no use in trying again. */
export interface Trouble {
  code: Failure['code'];
  /** Not there when the answer didn't say how long. */
  until: number | undefined;
  /** Instead of the usual words for this code. */
  words?: { title: string; text: string };
}

export const troubleOf = ({ code, wait }: Failure): Trouble => ({
  code,
  until: wait === undefined ? undefined : Date.now() + wait * 1000,
});

/** Shown above the fields. What has a time counts down, and is gone when the time is over. */
export function TroubleBanner({ trouble }: { trouble: Trouble }): ReactNode {
  const left = useSecondsLeft(trouble.until ?? 0);
  const { title, text } = trouble.words ?? wordsFor(trouble.code);
  const waits = trouble.until !== undefined && (trouble.code === 'LOCKED' || trouble.code === 'TOO_MANY_REQUESTS');
  if (waits && left === 0) return null;
  return (
    <Banner tone="error" title={title}>
      {waits ? `Try again in ${clock(left)}.` : text}
    </Banner>
  );
}
