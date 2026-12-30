'use client';

import { useState, type ReactNode } from 'react';

import type { Answer, Failure, NextStep } from '@credteller/api-client';
import { Input } from '@credteller/ui';

import { troubleOf, type Trouble } from './trouble.tsx';
import { useOneAtATime, type OneAtATime } from './waiting.ts';

// Seconds. The API refuses another email before the first, and the code before the second.
const BETWEEN_TWO = 45;
const CODE_WORKS = 15 * 60;
const secondsFromNow = (seconds: number): number => Date.now() + seconds * 1000;

export interface CodeByEmail {
  /** The field for the address, for the first page. */
  emailField: ReactNode;
  trouble: Trouble | undefined;
  /** Sends the first page, unless something else on it is missing. */
  submit: (event: { preventDefault: () => void }, ready?: boolean) => void;
  /** An email was asked for, so now comes the page for its code. */
  asked: boolean;
  /** The step that came at once, instead of an email. */
  instead: NextStep | undefined;
  /** To whom, from when it can ask for another one, and until when the code works. */
  sent: { to: string; againFrom: number; until: number };
  resend: () => Promise<Failure | 'sent' | 'too soon'>;
  /** Back to the first page, with what went wrong. */
  restart: (trouble?: Trouble) => void;
  /** The same after the code was right. It is used, so what was sent doesn't work any more. */
  restartWithoutCode: (trouble?: Trouble) => void;
  oneAtATime: OneAtATime;
}

const NOTHING_SENT = { to: '', withPassword: false, againFrom: 0, until: 0 };

/** Asks for a code by email: to sign in (Figma, Lender sign-up 15) or for a new password (17). */
export function useCodeByEmail(
  label: string,
  ask: (email: string) => Promise<Answer<NextStep>>,
  withPassword = false,
): CodeByEmail {
  const [email, setEmail] = useState('');
  const [noEmail, setNoEmail] = useState(false);
  const [trouble, setTrouble] = useState<Trouble>();
  const [asked, setAsked] = useState(false);
  const [sent, setSent] = useState(NOTHING_SENT);
  const [instead, setInstead] = useState<NextStep>();
  const oneAtATime = useOneAtATime();
  const [busy, run] = oneAtATime;
  const address = email.trim();

  /**
   * Too soon for another one is no failure: the one that was sent still works. A longer wait is another limit, and is one.
   * And without the password an owner got no email, so there the first one with it says how long to wait.
   */
  const send = async (): Promise<Failure | 'sent' | 'too soon'> => {
    const answer = await ask(address);
    setInstead(answer.ok && answer.data.next !== 'code' ? answer.data : undefined);
    const wait = answer.ok ? BETWEEN_TWO : (answer.wait ?? Infinity);
    const works = sent.to === address && (sent.withPassword || !withPassword);
    if (!answer.ok && (answer.code !== 'TOO_MANY_REQUESTS' || !works || wait > BETWEEN_TWO)) return answer;
    setSent({
      to: address,
      withPassword,
      againFrom: secondsFromNow(wait),
      until: answer.ok ? secondsFromNow(CODE_WORKS) : sent.until,
    });
    return answer.ok ? 'sent' : 'too soon';
  };

  const restart = (problem?: Trouble): void => {
    setTrouble(problem);
    setAsked(false);
  };

  return {
    emailField: (
      <Input
        label={label}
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
    ),
    trouble,
    submit: (event, ready = true) => {
      event.preventDefault();
      setNoEmail(address === '');
      if (address === '' || !ready) return;
      run(async () => {
        setTrouble(undefined);
        const answer = await send();
        if (typeof answer === 'string') setAsked(true);
        else if (answer.fields.email) setNoEmail(true);
        else setTrouble(troubleOf(answer));
        return undefined;
      });
    },
    asked,
    instead,
    sent,
    resend: send,
    restart,
    restartWithoutCode: (problem) => {
      setSent(NOTHING_SENT);
      restart(problem);
    },
    oneAtATime,
  };
}
