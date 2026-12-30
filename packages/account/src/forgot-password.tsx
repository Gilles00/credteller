'use client';

import { ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';

import { AccountPage, Button, LINK, Link, Note } from '@credteller/ui';

import { AfterCode, type AfterCodeProps } from './after-code.tsx';
import { useCodeByEmail } from './code-by-email.tsx';
import { CodePage } from './code-page.tsx';
import { TroubleBanner } from './trouble.tsx';

/** Figma, Lender sign-up 17 to 19. */
export function ForgotPassword({ kind, to, ownStep }: Pick<AfterCodeProps, 'kind' | 'to' | 'ownStep'>): ReactNode {
  const { emailField, trouble, submit, asked, sent, resend, restart, restartWithoutCode, oneAtATime } = useCodeByEmail(
    kind.emailLabel,
    kind.calls.forgotPassword,
  );
  if (asked) {
    return (
      <AfterCode kind={kind} to={to} onRestart={restartWithoutCode} oneAtATime={oneAtATime} ownStep={ownStep}>
        {(goOn) => (
          <CodePage
            kind={kind}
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
      {kind.whoHasPassword ? <Note icon={ShieldCheck}>{kind.whoHasPassword}</Note> : null}
    </AccountPage>
  );
}
