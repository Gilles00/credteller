'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { createApi, type NextStep } from '@credteller/api-client';
import { AccountPage, Button, RadioGroup } from '@credteller/ui';

import { NewPassword } from './new-password.tsx';
import { TroubleBanner, troubleOf, type Trouble } from './trouble.tsx';
import type { OneAtATime } from './waiting.ts';

const api = createApi('/api/v1');

/** Takes the step that the API names. Says `leaving` when they are in. */
export type GoOn = (step: NextStep) => 'leaving' | undefined;

/** What every step after the code needs. */
export interface StepProps {
  goOn: GoOn;
  /** It took too long, so back to the start. */
  onRestart: (trouble: Trouble) => void;
  /** Someone wants to go back. Says what went wrong when they can't. */
  onBack: (say: (trouble: Trouble) => void) => void;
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
  const [step, setStep] = useState<NextStep>();
  const [, run] = oneAtATime;
  // The code was right, so until the last step is done, whoever uses this browser can go on from here. When someone leaves in
  // any way, also by closing the page, it forgets the code.
  const open = step !== undefined;
  const nothingLeft = useRef(true);
  useEffect(() => {
    if (!open) return undefined;
    nothingLeft.current = false;
    const forget = (): void => {
      if (!nothingLeft.current) void api('signInForget', { keepalive: true });
      nothingLeft.current = true;
    };
    window.addEventListener('pagehide', forget);
    return () => {
      window.removeEventListener('pagehide', forget);
      forget();
    };
  }, [open]);

  const goOn: GoOn = (next) => {
    if (next.next === 'signed_in') {
      nothingLeft.current = true;
      // Loads the app anew, so that nothing that was typed here, and nothing of who was in before, stays in memory.
      window.location.replace(to);
      return 'leaving';
    }
    setStep(next);
    return undefined;
  };
  const restart = (trouble?: Trouble): void => {
    nothingLeft.current = true;
    setStep(undefined);
    onRestart(trouble);
  };
  const same: StepProps = {
    goOn,
    onRestart: restart,
    onBack: (say) => {
      // It is waited for. Its answer takes the cookie away, and must not take the one of the next email. And without an answer
      // nobody may think that this browser forgot it.
      run(async () => {
        const answer = await api('signInForget');
        if (answer.ok) restart();
        else say(troubleOf(answer));
        return undefined;
      });
    },
    oneAtATime,
  };
  if (step?.next === 'new_password') return <NewPassword {...same} />;
  if (step?.next === 'choose') return <ChooseBusiness businesses={step.businesses} {...same} />;
  return children(goOn);
}

interface ChooseBusinessProps extends StepProps {
  businesses: NextStep['businesses'];
}

/** For who works at more than one (Q31). Not drawn in Figma: the option cards of Lender sign-up 7, on this page. */
function ChooseBusiness({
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
      back={{
        label: 'Change email',
        onBack: () => {
          onBack(setTrouble);
        },
      }}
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
          const answer = await api('signInBusiness', { body: { id } });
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
