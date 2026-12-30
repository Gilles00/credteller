'use client';

import { Clock } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { createApi, type Failure } from '@credteller/api-client';
import { wordsFor } from '@credteller/core/words';
import { AccountPage, Button, CODE_LENGTH, CodeField, LINK, Note } from '@credteller/ui';

import type { GoOn } from './after-code.tsx';
import { TroubleBanner, troubleOf, type Trouble } from './trouble.tsx';
import { clock, useSecondsLeft, type OneAtATime } from './waiting.ts';

const api = createApi('/api/v1');

export interface CodePageProps {
  title: string;
  /** "Sign in", or "Continue" when something comes after it. */
  button: string;
  email: string;
  /** From when another email may be asked for. */
  againFrom: number;
  /** Asks for another email. When it is too soon, `againFrom` says until when, and the code that was sent still works. */
  resend: () => Promise<Failure | 'sent' | 'too soon'>;
  goOn: GoOn;
  onBack: () => void;
  oneAtATime: OneAtATime;
}

/** Figma, Lender sign-up 16 and 18, with the wrong code of 2a. */
export function CodePage({
  title,
  button,
  email,
  againFrom,
  resend,
  goOn,
  onBack,
  oneAtATime: [busy, run],
}: CodePageProps): ReactNode {
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState<string>();
  const [trouble, setTrouble] = useState<Trouble>();
  const [lost, setLost] = useState(false);
  const left = useSecondsLeft(againFrom);

  const fail = (failure: Failure): void => {
    const { title: what, text } = wordsFor(failure.code);
    // The code is what is wrong, so it is said at the code.
    if (failure.code === 'WRONG_CODE' || failure.code === 'CODE_ENDED') setWrong(`${what}. ${text}`);
    else setTrouble(troubleOf(failure));
  };

  const send = (): void => {
    if (code.length < CODE_LENGTH) {
      setWrong(`Type all ${String(CODE_LENGTH)} digits.`);
      return;
    }
    run(async () => {
      setWrong(undefined);
      setTrouble(undefined);
      const answer = await api('signInCode', { body: { code } });
      if (answer.ok) return goOn(answer.data);
      fail(answer);
      return undefined;
    });
  };

  const sendAgain = (): void => {
    run(async () => {
      setTrouble(undefined);
      const answer = await resend();
      if (answer === 'sent') {
        setCode('');
        setWrong(undefined);
      } else if (answer !== 'too soon') fail(answer);
      return undefined;
    });
  };

  return (
    <AccountPage
      title={title}
      back={{
        label: 'Change email',
        onBack: () => {
          if (!busy) onBack();
        },
      }}
      action={
        <Button type="submit" loading={busy}>
          {button}
        </Button>
      }
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <p className="ct-body-default wrap-break-word text-text-secondary">
        Enter the 6-digit code we sent to {email}, or tap the link in the email.
      </p>
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      <CodeField
        label="The 6-digit code from the email"
        autoFocus
        value={code}
        onChange={(digits) => {
          setCode(digits);
          setWrong(undefined);
        }}
        error={wrong}
      />
      <p className="ct-body-default text-text-secondary">
        Didn&apos;t get it?{' '}
        {left > 0 ? (
          <span className="ct-body-default-medium text-text-muted">Resend email in {clock(left)}</span>
        ) : (
          <button type="button" onClick={sendAgain} aria-disabled={busy || undefined} className={LINK}>
            Resend email
          </button>
        )}
      </p>
      <div className="flex flex-col items-start">
        <button
          type="button"
          aria-expanded={lost}
          onClick={() => {
            setLost(true);
          }}
          className={LINK}
        >
          I can&apos;t get my codes
        </button>
        {/* The page for it, Figma 20, comes with M1.9. */}
        {lost ? (
          <p role="status" className="ct-body-default mt-4 text-text-secondary">
            Call CredTeller. We help you to get back in.
          </p>
        ) : null}
      </div>
      <Note icon={Clock}>
        The code and the link work once, for 15 minutes. Can&apos;t find it? Check your spam folder.
      </Note>
    </AccountPage>
  );
}
