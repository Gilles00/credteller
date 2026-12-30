'use client';

import { ShieldCheck } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

import { createApi, type Failure } from '@credteller/api-client';
import { AccountPage, Button, Input, Note } from '@credteller/ui';

import { AfterCode } from './after-code.tsx';
import { CodePage } from './code-page.tsx';
import { TroubleBanner, troubleOf, type Trouble } from './trouble.tsx';
import { useOneAtATime } from './waiting.ts';

const api = createApi('/api/v1');
// Seconds. The API refuses another email before the first, and the code before the second.
const BETWEEN_TWO = 45;
const CODE_WORKS = 15 * 60;
const secondsFromNow = (seconds: number): number => Date.now() + seconds * 1000;

/**
 * Figma, Lender sign-up 15 and 16. Another email needs the password again, so it stays in the memory of this page, and nowhere
 * else, until the code was right, another email is wanted, or the code has ended.
 */
export function SignIn({ to }: { to: string }): ReactNode {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [noEmail, setNoEmail] = useState(false);
  const [trouble, setTrouble] = useState<Trouble>();
  const [step, setStep] = useState<'email' | 'code'>('email');
  // For whom this browser has a code, and from when it can ask for another one.
  const [sent, setSent] = useState({ to: '', againFrom: 0, until: 0 });
  const oneAtATime = useOneAtATime();
  const [busy, run] = oneAtATime;
  const address = email.trim();

  /** Too soon for another one is no failure: the one that was sent still works. A longer wait is another limit, and is one. */
  const ask = async (): Promise<Failure | 'sent' | 'too soon'> => {
    const answer = await api('signIn', { body: { email: address, ...(password === '' ? {} : { password }) } });
    const wait = answer.ok ? BETWEEN_TWO : (answer.wait ?? Infinity);
    if (!answer.ok && (answer.code !== 'TOO_MANY_REQUESTS' || sent.to !== address || wait > BETWEEN_TWO)) return answer;
    setSent({
      to: address,
      againFrom: secondsFromNow(wait),
      until: answer.ok ? secondsFromNow(CODE_WORKS) : sent.until,
    });
    return answer.ok ? 'sent' : 'too soon';
  };

  const restart = (): void => {
    if (busy) return;
    setPassword('');
    setTrouble(undefined);
    setStep('email');
  };

  const keepsPassword = step === 'code' && password !== '' && !busy;
  useEffect(() => {
    if (!keepsPassword) return undefined;
    // By the clock, because a computer that slept doesn't count.
    const timer = setInterval(() => {
      if (Date.now() < sent.until) return;
      setPassword('');
      setTrouble({ code: 'CODE_ENDED', until: undefined });
      setStep('email');
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [keepsPassword, sent.until]);

  if (step === 'code') {
    return (
      <AfterCode to={to} onRestart={restart} oneAtATime={oneAtATime}>
        {(goOn) => (
          <CodePage
            title="Enter your sign-in code"
            button="Sign in"
            email={sent.to}
            againFrom={sent.againFrom}
            resend={ask}
            goOn={(next) => {
              setPassword('');
              return goOn(next);
            }}
            onBack={restart}
            oneAtATime={oneAtATime}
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
        readOnly={busy} // What was asked for is what the next page says.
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
        readOnly={busy}
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
      />
      <Note icon={ShieldCheck}>Owners enter their password, then a code. Other users only need the code.</Note>
    </AccountPage>
  );
}
