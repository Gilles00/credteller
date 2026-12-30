'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import type { Answer, Failure, HowToConfirm } from '@credteller/api-client';
import { wordsFor } from '@credteller/core/words';
import { Button, CODE_LENGTH, CodeField, Dialog, Input, LINK } from '@credteller/ui';

import { goToSignIn } from './data.tsx';
import { TroubleBanner, troubleOf, type Trouble } from './trouble.tsx';
import { clock, useOneAtATime, useSecondsLeft } from './waiting.ts';

export interface ConfirmCalls {
  /** Says what to type, and sends the code when it comes by email. */
  start: () => Promise<Answer<HowToConfirm>>;
  confirm: (typed: string) => Promise<Answer<undefined>>;
}

export interface Confirm {
  /** Stands on the page, above any other pop-up. */
  dialog: ReactNode;
  /**
   * Sends something important. When the API wants to know first who it is, they are asked, and it is sent again. `stopped`
   * says that they didn't want to: nothing happened.
   */
  sure: <T>(send: () => Promise<Answer<T>>) => Promise<Answer<T> | 'stopped'>;
}

/** Someone who is signed in leaves for the sign-in page when they aren't any more. The page stays as it is until then. */
async function orSignIn<T>(asked: Promise<Answer<T>>): Promise<Answer<T>> {
  const answer = await asked;
  if (answer.ok || answer.code !== 'NOT_SIGNED_IN') return answer;
  goToSignIn();
  return new Promise<never>(() => undefined);
}

/** For what an owner is asked again (NOT_CONFIRMED): it isn't drawn in Figma, and looks as the other pop-ups do. */
export function useConfirm(calls: ConfirmCalls): Confirm {
  const [asking, setAsking] = useState<{ how: HowToConfirm['how']; done: (yes: boolean) => void }>();
  return {
    dialog: asking ? <IsItYou calls={calls} {...asking} /> : null,
    sure: async (send) => {
      const answer = await orSignIn(send());
      if (answer.ok || answer.code !== 'NOT_CONFIRMED') return answer;
      const started = await orSignIn(calls.start());
      if (!started.ok) return started;
      const yes = await new Promise<boolean>((done) => {
        setAsking({ how: started.data.how, done });
      });
      setAsking(undefined);
      return yes ? orSignIn(send()) : 'stopped';
    },
  };
}

// Seconds. Before then the API sends no other one.
const BETWEEN_TWO = 45;
const fromNow = (): number => Date.now() + BETWEEN_TWO * 1000;
const AT_THE_FIELD: readonly Failure['code'][] = ['WRONG_OWN_PASSWORD', 'WRONG_CODE', 'WRONG_APP_CODE', 'CODE_ENDED'];

interface IsItYouProps {
  calls: ConfirmCalls;
  how: HowToConfirm['how'];
  done: (yes: boolean) => void;
}

function IsItYou({ calls, how, done }: IsItYouProps): ReactNode {
  const [typed, setTyped] = useState('');
  const [wrong, setWrong] = useState<string>();
  const [trouble, setTrouble] = useState<Trouble>();
  const [againFrom, setAgainFrom] = useState(fromNow);
  const left = useSecondsLeft(againFrom);
  const [busy, run] = useOneAtATime();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  // The field that is wrong gets the cursor, so that a screen reader reads out why.
  useEffect(() => {
    if (wrong) form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
  }, [wrong]);
  const change = (value: string): void => {
    setTyped(value);
    setWrong(undefined);
  };

  const send = (): void => {
    if (how === 'password' ? typed === '' : typed.length < CODE_LENGTH) {
      setWrong(how === 'password' ? 'Type your password.' : `Type all ${String(CODE_LENGTH)} digits.`);
      return;
    }
    run(async () => {
      setTrouble(undefined);
      const answer = await orSignIn(calls.confirm(typed));
      if (answer.ok) done(true);
      else if (AT_THE_FIELD.includes(answer.code)) {
        const { title, text } = wordsFor(answer.code);
        setWrong(`${title}. ${text}`);
      } else setTrouble(troubleOf(answer));
      return undefined;
    });
  };

  const sendAgain = (): void => {
    run(async () => {
      setTrouble(undefined);
      const answer = await orSignIn(calls.start());
      if (answer.ok) {
        change('');
        setAgainFrom(fromNow());
      } else setTrouble(troubleOf(answer));
      return undefined;
    });
  };

  return (
    <Dialog
      open
      onClose={() => {
        done(false);
      }}
      busy={busy}
      title="Is it still you?"
      primary={
        <Button type="submit" form={formId} loading={busy}>
          Continue
        </Button>
      }
      secondary={
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            done(false);
          }}
        >
          Cancel
        </Button>
      }
    >
      <form
        ref={form}
        id={formId}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <p className="ct-body-default text-text-secondary">
          {how === 'password'
            ? 'This is important, so type your password to go on.'
            : how === 'code'
              ? 'This is important, so enter the 6-digit code we sent to your email.'
              : 'This is important, so enter the 6-digit code that your app shows now.'}
        </p>
        {trouble ? <TroubleBanner trouble={trouble} /> : null}
        {how === 'password' ? (
          <Input
            label="Password"
            type="password"
            autoComplete="current-password"
            autoFocus
            readOnly={busy}
            value={typed}
            onChange={(event) => {
              change(event.target.value);
            }}
            error={wrong}
          />
        ) : (
          <CodeField label="The 6-digit code" autoFocus value={typed} onChange={change} error={wrong} />
        )}
        {how === 'code' ? (
          <p className="ct-body-default text-text-secondary">
            Didn&apos;t get it?{' '}
            {left > 0 ? (
              <span className="ct-body-default-medium text-text-muted">Resend code in {clock(left)}</span>
            ) : (
              <button type="button" onClick={sendAgain} aria-disabled={busy || undefined} className={LINK}>
                Resend code
              </button>
            )}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
