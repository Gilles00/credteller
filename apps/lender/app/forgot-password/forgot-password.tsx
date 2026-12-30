'use client';

import { ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';

import { createApi } from '@credteller/api-client';
import { AccountPage, Button, LINK, Link, Note } from '@credteller/ui';

import { AfterCode } from '../sign-in/after-code.tsx';
import { useCodeByEmail } from '../sign-in/code-by-email.tsx';
import { CodePage } from '../sign-in/code-page.tsx';
import { TroubleBanner } from '../sign-in/trouble.tsx';

const api = createApi('/api/v1');

/** Figma, Lender sign-up 17 to 19. */
export function ForgotPassword({ to }: { to: string }): ReactNode {
  const { emailField, trouble, submit, asked, sent, resend, restart, restartWithoutCode, oneAtATime } = useCodeByEmail(
    (email) => api('forgotPassword', { body: { email } }),
  );
  if (asked) {
    return (
      <AfterCode to={to} onRestart={restartWithoutCode} oneAtATime={oneAtATime}>
        {(goOn) => (
          <CodePage
            title="Enter the reset code"
            button="Continue"
            email={sent.to}
            againFrom={sent.againFrom}
            resend={resend}
            goOn={goOn}
            onBack={restart}
            oneAtATime={oneAtATime}
          />
        )}
      </AfterCode>
    );
  }
  return (
    <AccountPage
      title="Forgot your password?"
      action={
        <Button type="submit" loading={oneAtATime[0]}>
          Send code
        </Button>
      }
      otherwise={
        <>
          Remembered it?{' '}
          <Link
            href={to === '/' ? '/sign-in' : `/sign-in?back=${encodeURIComponent(to)}`}
            onClick={(event) => {
              if (oneAtATime[0]) event.preventDefault(); // An answer on its way could take the cookie of the other page.
            }}
            className={LINK}
          >
            Sign in
          </Link>
        </>
      }
      onSubmit={submit}
    >
      <p className="ct-body-default text-text-secondary">We&apos;ll send a code to your email.</p>
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      {emailField}
      <Note icon={ShieldCheck}>Only owners have a password. Other users sign in with a code.</Note>
    </AccountPage>
  );
}
