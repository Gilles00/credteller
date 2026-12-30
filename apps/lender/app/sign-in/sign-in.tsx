'use client';

import { ShieldCheck } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

import { createApi } from '@credteller/api-client';
import { AccountPage, Button, Input, LINK, Link, Note } from '@credteller/ui';

import { AfterCode } from './after-code.tsx';
import { useCodeByEmail } from './code-by-email.tsx';
import { CodePage } from './code-page.tsx';
import { TroubleBanner, type Trouble } from './trouble.tsx';

const api = createApi('/api/v1');

/**
 * Figma, Lender sign-up 15 and 16. Another email needs the password again, so it stays in the memory of this page, and nowhere
 * else, until the code was right, another email is wanted, or the code has ended.
 */
export function SignIn({ to }: { to: string }): ReactNode {
  const [password, setPassword] = useState('');
  const { emailField, trouble, submit, asked, sent, resend, restart, oneAtATime } = useCodeByEmail((email) =>
    api('signIn', { body: { email, ...(password === '' ? {} : { password }) } }),
  );
  const [busy] = oneAtATime;
  const startAgain = (problem?: Trouble): void => {
    setPassword('');
    restart(problem);
  };

  const keepsPassword = asked && password !== '' && !busy;
  useEffect(() => {
    if (!keepsPassword) return undefined;
    // By the clock, because a computer that slept doesn't count.
    const timer = setInterval(() => {
      if (Date.now() >= sent.until) startAgain({ code: 'CODE_ENDED', until: undefined });
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  });

  if (asked) {
    return (
      <AfterCode to={to} onRestart={startAgain} oneAtATime={oneAtATime}>
        {(goOn) => (
          <CodePage
            title="Enter your sign-in code"
            button="Sign in"
            email={sent.to}
            againFrom={sent.againFrom}
            resend={resend}
            goOn={(next) => {
              setPassword('');
              return goOn(next);
            }}
            onBack={startAgain}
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
      onSubmit={submit}
    >
      <p className="ct-body-default text-text-secondary">Use your email.</p>
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      {emailField}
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
      <div className="flex">
        <Link
          href={to === '/' ? '/forgot-password' : `/forgot-password?back=${encodeURIComponent(to)}`}
          className={LINK}
        >
          Forgot your password?
        </Link>
      </div>
      <Note icon={ShieldCheck}>Owners enter their password, then a code. Other users only need the code.</Note>
    </AccountPage>
  );
}
