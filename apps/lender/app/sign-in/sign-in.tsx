'use client';

import { ShieldCheck } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { createApi, type Failure } from '@credteller/api-client';
import { AccountPage, Button, Input, Note } from '@credteller/ui';

import { AfterCode } from './after-code.tsx';
import { CodePage } from './code-page.tsx';
import { TroubleBanner, troubleOf, type Trouble } from './trouble.tsx';
import { useOneAtATime } from './waiting.ts';

const api = createApi('/api/v1');
const BETWEEN_TWO = 45; // Seconds. The API refuses another email before that.

/** Figma, Lender sign-up 15 and 16. The password stays in the memory of this page only: another email needs it again. */
export function SignIn({ to }: { to: string }): ReactNode {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [noEmail, setNoEmail] = useState(false);
  const [trouble, setTrouble] = useState<Trouble>();
  const [step, setStep] = useState<'email' | 'code'>('email');
  // For whom this browser has a code, and from when it can ask for another one.
  const [sent, setSent] = useState({ to: '', againFrom: 0 });
  const [busy, run] = useOneAtATime();
  const address = email.trim();

  /** Too soon for another one is no failure: the one that was sent still works. */
  const ask = async (): Promise<Failure | 'sent' | 'too soon'> => {
    const answer = await api('signIn', { body: { email: address, ...(password === '' ? {} : { password }) } });
    const tooSoon = !answer.ok && answer.code === 'TOO_MANY_REQUESTS' && sent.to === address;
    if (!answer.ok && !tooSoon) return answer;
    const wait = answer.ok ? BETWEEN_TWO : (answer.wait ?? BETWEEN_TWO);
    setSent({ to: address, againFrom: Date.now() + wait * 1000 });
    return tooSoon ? 'too soon' : 'sent';
  };

  const restart = (): void => {
    setTrouble(undefined);
    setStep('email');
  };

  if (step === 'code') {
    return (
      <AfterCode to={to} onRestart={restart}>
        {(goOn) => (
          <CodePage
            title="Enter your sign-in code"
            button="Sign in"
            email={address}
            againFrom={sent.againFrom}
            resend={ask}
            goOn={goOn}
            onBack={restart}
          />
        )}
      </AfterCode>
    );
  }

  return (
    <AccountPage
      title="Sign in to CredTeller"
      action={
        <Button type="submit" loading={busy}>
          Continue
        </Button>
      }
      onSubmit={(event) => {
        event.preventDefault();
        setNoEmail(address === '');
        if (address === '') return;
        run(async () => {
          setTrouble(undefined);
          const asked = await ask();
          if (typeof asked === 'string') setStep('code');
          else if (asked.fields.email) setNoEmail(true);
          else setTrouble(troubleOf(asked));
          return undefined;
        });
      }}
    >
      <p className="ct-body-default text-text-secondary">Use your email.</p>
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      <Input
        label="Your email"
        type="email"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        value={email}
        onChange={(event) => {
          setEmail(event.target.value);
          setNoEmail(false);
        }}
        error={noEmail ? 'Type your email address, such as name@example.com.' : undefined}
      />
      <Input
        label="Password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
      />
      <Note icon={ShieldCheck}>Owners enter their password, then a code. Other users only need the code.</Note>
    </AccountPage>
  );
}
