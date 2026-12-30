'use client';

import { useState, type ReactNode } from 'react';

import {
  TroubleBanner,
  api,
  clock,
  troubleOf,
  useOneAtATime,
  useProof,
  useRead,
  useSecondsLeft,
  type Trouble,
} from '@credteller/account';
import type { Failure, Invitation as Invited } from '@credteller/api-client';
import { wordsFor } from '@credteller/core/words';
import {
  AccountPage,
  Banner,
  Button,
  CODE_LENGTH,
  CodeField,
  Facts,
  LINK,
  Loading,
  buttonClasses,
} from '@credteller/ui';

/** The link in the email to someone whom an owner added (Figma, Users and roles 4). */
export function Join(): ReactNode {
  const proof = useProof();
  // Another link is another invitation: nothing that was typed for the one before stays.
  return proof === undefined ? <Waiting /> : <Invitation key={proof} proof={proof} />;
}

const nothing = (event: { preventDefault: () => void }): void => {
  event.preventDefault();
};

const Waiting = (): ReactNode => (
  <AccountPage
    title="Join CredTeller"
    action={
      <Button type="submit" loading>
        Send code
      </Button>
    }
    onSubmit={nothing}
  >
    <Loading rows={2} />
  </AccountPage>
);

// A lender's user has no password, so the words for CredTeller's own staff don't fit.
const ENDED = {
  title: "This invitation doesn't work any more",
  text: 'Have you joined already? Then sign in with your email. If not, ask the person who invited you to send it again.',
};
const troubleWith = (failure: Failure): Trouble =>
  // Nobody types a link, so half a one is as good as none.
  failure.code === 'INVITATION_ENDED' || failure.fields.proof
    ? { code: 'INVITATION_ENDED', until: undefined, words: ENDED }
    : troubleOf(failure);

function Invitation({ proof }: { proof: string }): ReactNode {
  // Looking uses nothing up and sends nothing, so a program that opens the links in an email does no harm.
  const { data, error, refetch } = useRead(
    ['invitation', proof],
    (signal) => api('invitation', { body: { proof }, signal }),
    { keep: false, again: false },
  );
  const [ended, setEnded] = useState<Trouble>();
  const trouble = ended ?? (error && !data ? troubleWith(error.failure) : undefined);
  if (trouble)
    return (
      <AccountPage
        title="Join CredTeller"
        action={
          trouble.code === 'INVITATION_ENDED' ? (
            <a href="/sign-in" className={buttonClasses('primary', 'default')}>
              Sign in
            </a>
          ) : (
            <Button type="submit">Try again</Button>
          )
        }
        onSubmit={(event) => {
          event.preventDefault();
          refetch();
        }}
      >
        <TroubleBanner trouble={trouble} />
      </AccountPage>
    );
  if (!data) return <Waiting />;
  return <Welcome proof={proof} invitation={data} onEnded={setEnded} />;
}

interface WelcomeProps {
  proof: string;
  invitation: Invited;
  onEnded: (trouble: Trouble) => void;
}

function Welcome({ proof, invitation, onEnded }: WelcomeProps): ReactNode {
  const [againFrom, setAgainFrom] = useState<number>();
  const left = useSecondsLeft(againFrom ?? 0);
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState<string>();
  const [trouble, setTrouble] = useState<Trouble>();
  const [busy, run] = useOneAtATime();
  const asked = againFrom !== undefined;
  const { name, email, business, role, branches, added_by: owner } = invitation;

  const fail = (failure: Failure): void => {
    const { title, text } = wordsFor(failure.code);
    if (failure.code === 'INVITATION_ENDED') onEnded(troubleWith(failure));
    else if (failure.code === 'WRONG_CODE' || failure.code === 'CODE_ENDED') setWrong(`${title}. ${text}`);
    else setTrouble(troubleOf(failure));
  };

  const ask = (): void => {
    run(async () => {
      setTrouble(undefined);
      const answer = await api('invitationCode', { body: { proof } });
      if (answer.ok) {
        setCode('');
        setWrong(undefined);
        setAgainFrom(Date.now() + answer.data.wait * 1000);
      } else fail(answer);
      return undefined;
    });
  };

  const join = (): void => {
    if (code.length < CODE_LENGTH) {
      setWrong(`Type all ${String(CODE_LENGTH)} digits.`);
      return;
    }
    run(async () => {
      setTrouble(undefined);
      const answer = await api('signInCode', { body: { code } });
      if (answer.ok) {
        // Loads the app anew, so that nothing of who used this browser before stays in memory.
        window.location.replace('/');
        return 'leaving';
      }
      fail(answer);
      return undefined;
    });
  };

  return (
    <AccountPage
      title={`Join ${business}`}
      action={
        <Button type="submit" loading={busy}>
          {asked ? 'Join' : 'Send code'}
        </Button>
      }
      onSubmit={(event) => {
        event.preventDefault();
        if (asked) join();
        else ask();
      }}
    >
      <Facts
        facts={[
          { label: 'Your name', value: name },
          { label: 'Your role', value: role },
          { label: 'Branch', value: branches?.join(', ') ?? 'All branches' },
          { label: 'Added by', value: owner },
        ]}
      />
      <p className="ct-body-default wrap-anywhere text-text-secondary">
        {asked ? `Enter the 6-digit code we sent to ${email}.` : `To join, you need the code that we send to ${email}.`}
      </p>
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      {asked ? (
        <>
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
              <span className="ct-body-default-medium text-text-muted">Resend code in {clock(left)}</span>
            ) : (
              <button type="button" onClick={ask} aria-disabled={busy || undefined} className={LINK}>
                Resend code
              </button>
            )}
          </p>
        </>
      ) : null}
      <Banner title="Use your own email">Everything you record carries your name. Don&apos;t share your code.</Banner>
    </AccountPage>
  );
}
