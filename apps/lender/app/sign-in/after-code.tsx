'use client';

import { useState, type ReactNode } from 'react';

import { createApi, type NextStep } from '@credteller/api-client';
import { AccountPage, Button, RadioGroup } from '@credteller/ui';

import { TroubleBanner, troubleOf, type Trouble } from './trouble.tsx';
import { useOneAtATime } from './waiting.ts';

const api = createApi('/api/v1');

/** Takes the step that the API names. Says `leaving` when they are in. */
export type GoOn = (step: NextStep) => 'leaving' | undefined;

export interface AfterCodeProps {
  /** The page to open once they are in. */
  to: string;
  /** Back to the start, for another email. */
  onRestart: () => void;
  /** Where the code is typed, or the link is opened. */
  children: (goOn: GoOn) => ReactNode;
}

/** What comes after a right code: in, or first which business. */
export function AfterCode({ to, onRestart, children }: AfterCodeProps): ReactNode {
  const [businesses, setBusinesses] = useState<NextStep['businesses']>([]);
  const goOn: GoOn = (step) => {
    if (step.next === 'signed_in') {
      // Loads the app anew, so that nothing that was typed here, and nothing of who was in before, stays in memory.
      window.location.replace(to);
      return 'leaving';
    }
    setBusinesses(step.businesses);
    return undefined;
  };
  if (businesses.length === 0) return children(goOn);
  const restart = (): void => {
    setBusinesses([]);
    onRestart();
  };
  return <ChooseBusiness businesses={businesses} goOn={goOn} onRestart={restart} />;
}

interface ChooseBusinessProps {
  businesses: NextStep['businesses'];
  goOn: GoOn;
  onRestart: () => void;
}

/** For who works at more than one (Q31). Not drawn in Figma: the option cards of Lender sign-up 7, on this page. */
function ChooseBusiness({ businesses, goOn, onRestart }: ChooseBusinessProps): ReactNode {
  const [id, setId] = useState('');
  const [missing, setMissing] = useState(false);
  const [trouble, setTrouble] = useState<Trouble>();
  const [busy, run] = useOneAtATime();
  return (
    <AccountPage
      title="Choose a business"
      back={{ label: 'Change email', onBack: onRestart }}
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
          setTrouble(troubleOf(answer));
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
