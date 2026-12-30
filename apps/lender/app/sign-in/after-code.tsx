'use client';

import { useState, type ReactNode } from 'react';

import { createApi, type NextStep } from '@credteller/api-client';
import { AccountPage, Button, RadioGroup } from '@credteller/ui';

import { NewPassword } from './new-password.tsx';
import { TroubleBanner, troubleOf, type Trouble } from './trouble.tsx';
import { useWhenOver, type OneAtATime } from './waiting.ts';

const api = createApi('/api/v1');

// How long the API waits for the step after the code.
const STEP_WORKS = 15 * 60 * 1000;

/** Takes the step that the API names. Says `leaving` when they are in. */
export type GoOn = (step: NextStep) => 'leaving' | undefined;

/** What every step after the code needs. */
export interface StepProps {
  goOn: GoOn;
  /** It took too long, so back to the start. */
  onRestart: (trouble: Trouble) => void;
  /** Someone wants to go back. */
  onBack: () => void;
  oneAtATime: OneAtATime;
}

export interface AfterCodeProps {
  /** The page to open once they are in. */
  to: string;
  /** Back to the start: for another email, or because it took too long. */
  onRestart: (trouble?: Trouble) => void;
  /** The same for every step, so that two of them never ask at once. */
  oneAtATime: OneAtATime;
  /** Where the code is typed, or the link is opened. */
  children: (goOn: GoOn) => ReactNode;
}

/** What comes after a right code: in, or first a new password, or which business. */
export function AfterCode({ to, onRestart, oneAtATime, children }: AfterCodeProps): ReactNode {
  const [step, setStep] = useState<NextStep & { until: number }>();
  const [busy] = oneAtATime;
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
    setStep(undefined);
    onRestart(trouble);
  };
  // What was typed doesn't stay on a page that nobody uses any more.
  useWhenOver(busy ? undefined : step?.until, () => {
    restart({ code: 'CODE_ENDED', until: undefined });
  });
  const same: StepProps = {
    goOn,
    onRestart: restart,
    onBack: () => {
      if (!busy) restart();
    },
    oneAtATime,
  };
  if (step?.next === 'new_password') return <NewPassword ticket={step.ticket} {...same} />;
  if (step?.next === 'choose') return <ChooseBusiness ticket={step.ticket} businesses={step.businesses} {...same} />;
  return children(goOn);
}

interface ChooseBusinessProps extends StepProps {
  /** It came with the right code, and the API needs it back. */
  ticket: string | undefined;
  businesses: NextStep['businesses'];
}

/** For who works at more than one (Q31). Not drawn in Figma: the option cards of Lender sign-up 7, on this page. */
function ChooseBusiness({
  ticket,
  businesses,
  goOn,
  onRestart,
  onBack,
  oneAtATime: [busy, run],
}: ChooseBusinessProps): ReactNode {
  const [id, setId] = useState('');
  const [missing, setMissing] = useState(false);
  const [trouble, setTrouble] = useState<Trouble>();
  return (
    <AccountPage
      title="Choose a business"
      back={{ label: 'Change email', onBack }}
      action={
        <Button type="submit" loading={busy}>
          Continue
        </Button>
      }
      onSubmit={(event) => {
        event.preventDefault();
        setMissing(id === '');
        if (id === '') return;
        run(async () => {
          const answer = await api('signInBusiness', { body: { id, ...(ticket ? { ticket } : {}) } });
          if (answer.ok) return goOn(answer.data);
          if (answer.code === 'CODE_ENDED') onRestart(troubleOf(answer));
          else setTrouble(troubleOf(answer));
          return undefined;
        });
      }}
    >
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      <RadioGroup
        legend="Your email is used at more than one business. Which one do you want to open?"
        cards
        options={businesses.map((business) => ({ value: business.id, label: business.name }))}
        value={id}
        onChange={(event) => {
          setId(event.target.value);
          setMissing(false);
        }}
        error={missing ? 'Choose one.' : undefined}
      />
    </AccountPage>
  );
}
