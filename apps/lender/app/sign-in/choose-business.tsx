'use client';

import { useState, type ReactNode } from 'react';

import { TroubleBanner, api, troubleOf, type StepProps, type Trouble } from '@credteller/account';
import type { NextStep } from '@credteller/api-client';
import { AccountPage, Button, RadioGroup } from '@credteller/ui';

interface ChooseBusinessProps extends StepProps {
  /** It came with the right code, and the API needs it back. */
  ticket: string | undefined;
  businesses: NextStep['businesses'];
}

/** For who works at more than one (Q31). Not drawn in Figma: the option cards of Lender sign-up 7, on this page. */
export function ChooseBusiness({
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
