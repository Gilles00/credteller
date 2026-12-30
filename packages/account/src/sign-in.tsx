'use client';

import { ShieldCheck } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { AccountPage, Button, Input, LINK, Link, Note } from '@credteller/ui';

import { AfterCode, type AfterCodeProps } from './after-code.tsx';
import { useCodeByEmail } from './code-by-email.tsx';
import { CodePage } from './code-page.tsx';
import { TroubleBanner, type Trouble } from './trouble.tsx';
import { useWhenOver } from './waiting.ts';

const PASSWORD_STAYS = 15 * 60 * 1000;

/**
 * Figma, Lender sign-up 15 and 16, Admin 60a and 60b, Sales rep 13a and 13b. Another email needs the password again, so it stays in the memory of this page, and nowhere
 * else, until the code was right here, another email address is wanted, or 15 minutes after it was typed.
 */
export function SignIn({ kind, to, ownStep }: Pick<AfterCodeProps, 'kind' | 'to' | 'ownStep'>): ReactNode {
  const { title, text, needsPassword, note } = kind.signIn;
  const [password, setPassword] = useState('');
  const [forgetAt, setForgetAt] = useState(0);
  const [noPassword, setNoPassword] = useState(false);
  const { emailField, trouble, submit, asked, instead, sent, resend, restart, restartWithoutCode, oneAtATime } =
    useCodeByEmail(
      kind.emailLabel,
      async (email) => {
        const answer = await kind.calls.signIn(email, password);
        if (answer.ok && answer.data.next !== 'code') setPassword(''); // No email comes, so nothing asks for another one.
        return answer;
      },
      password !== '',
    );
  const [busy] = oneAtATime;
  const startAgain = (problem?: Trouble): void => {
    setPassword('');
    restart(problem);
  };

  // Counted from the typing, so that asking for another email doesn't make it longer.
  useWhenOver(password !== '' && !busy ? forgetAt : undefined, () => {
    if (asked) startAgain({ code: 'CODE_ENDED', until: undefined });
    else setPassword('');
  });

  if (asked) {
    return (
      <AfterCode
        key={instead?.next}
        kind={kind}
        to={to}
        first={instead}
        onRestart={restartWithoutCode}
        oneAtATime={oneAtATime}
        ownStep={ownStep}
      >
        {(goOn) => (
          <CodePage
            kind={kind}
            title={kind.code.title}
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
      title={title}
      action={
        <Button type="submit" loading={busy}>
          Continue
        </Button>
      }
      onSubmit={(event) => {
        const missing = needsPassword && password === '';
        setNoPassword(missing);
        submit(event, !missing);
      }}
    >
      <p className="ct-body-default text-text-secondary">{text}</p>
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
          setForgetAt(Date.now() + PASSWORD_STAYS);
          setNoPassword(false);
        }}
        error={noPassword ? 'Type your password.' : undefined}
      />
      <div className="flex">
        <Link
          href={to === '/' ? '/forgot-password' : `/forgot-password?back=${encodeURIComponent(to)}`}
          onClick={(event) => {
            if (busy) event.preventDefault(); // An answer on its way could take the cookie of the other page.
          }}
          className={LINK}
        >
          Forgot your password?
        </Link>
      </div>
      {note ? <Note icon={ShieldCheck}>{note}</Note> : null}
    </AccountPage>
  );
}
