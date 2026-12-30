'use client';

import { useState, type ReactNode } from 'react';

import type { NextStep } from '@credteller/api-client';

import type { Kind } from './kind.ts';
import { NewPassword } from './new-password.tsx';
import type { Trouble } from './trouble.tsx';
import { useWhenOver, type OneAtATime } from './waiting.ts';

// How long the API waits for the step after the code.
const STEP_WORKS = 15 * 60 * 1000;
const TOO_LONG = { title: 'That took too long', text: 'Sign in again.' };

/** Takes the step that the API names. Says `leaving` when they are in. */
export type GoOn = (step: NextStep) => 'leaving' | undefined;

/** What every step after the code needs. */
export interface StepProps {
  goOn: GoOn;
  /** They are in, but have something to read first. It doesn't run out any more. */
  onIn: () => void;
  /** It took too long, so back to the start. */
  onRestart: (trouble: Trouble) => void;
  /** Someone wants to go back. */
  onBack: () => void;
  oneAtATime: OneAtATime;
}

export interface AfterCodeProps {
  kind: Kind;
  /** The page to open once they are in. */
  to: string;
  /** The step to begin with, when no code comes before it. */
  first?: NextStep | undefined;
  /** Back to the start: for another email, or because it took too long. */
  onRestart: (trouble?: Trouble) => void;
  /** The same for every step, so that two of them never ask at once. */
  oneAtATime: OneAtATime;
  /** The page of a step that only this app has. */
  ownStep?: ((step: NextStep, props: StepProps) => ReactNode) | undefined;
  /** Where the code is typed, or the link is opened. */
  children: (goOn: GoOn) => ReactNode;
}

/** What comes after a right code: in, or first a new password, or a step of the app's own. */
export function AfterCode({ kind, to, first, onRestart, oneAtATime, ownStep, children }: AfterCodeProps): ReactNode {
  const [step, setStep] = useState<(NextStep & { until: number | undefined }) | undefined>(
    () => first && { ...first, until: Date.now() + STEP_WORKS },
  );
  const [busy, run] = oneAtATime;
  const goOn: GoOn = (next) => {
    if (next.next === 'signed_in') {
      // Loads the app anew, so that nothing that was typed here, and nothing of who was in before, stays in memory.
      window.location.replace(to);
      return 'leaving';
    }
    // The step is in the memory of this page only, and so is what the API needs to go on from it.
    setStep({ ...next, until: Date.now() + STEP_WORKS });
    return undefined;
  };
  const restart = (trouble?: Trouble): void => {
    // The app shows a new code each time, so there is none to ask for.
    const ofTheApp = step?.next === 'app' || step?.next === 'set_up_app';
    setStep(undefined);
    onRestart(trouble?.code === 'CODE_ENDED' && ofTheApp ? { words: TOO_LONG, ...trouble } : trouble);
  };
  // What was typed doesn't stay on a page that nobody uses any more.
  useWhenOver(busy ? undefined : step?.until, () => {
    restart({ code: 'CODE_ENDED', until: undefined });
  });
  const same: StepProps = {
    goOn,
    onIn: () => {
      setStep((now) => now && { ...now, until: undefined });
    },
    onRestart: restart,
    onBack: () => {
      if (busy) return;
      restart();
      // Whoever uses this browser next can't go on from there. One at a time, so that it never takes a newer cookie.
      run(async () => {
        await kind.calls.forget();
        return undefined;
      });
    },
    oneAtATime,
  };
  if (step?.next === 'new_password') return <NewPassword kind={kind} ticket={step.ticket} {...same} />;
  return (step && ownStep?.(step, same)) ?? children(goOn);
}
