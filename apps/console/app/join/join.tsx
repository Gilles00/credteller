'use client';

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import {
  TroubleBanner,
  api,
  troubleOf,
  useChosenPassword,
  useOneAtATime,
  useRead,
  type Trouble,
} from '@credteller/account';
import type { StaffInvitation } from '@credteller/api-client';
import { AccountPage, Button, Checkbox, LINK, Link, Loading, buttonClasses } from '@credteller/ui';

// The API decides (apps/api/credteller/accounts/passwords.py).
const SHORTEST = 12;

/** What proves the invitation stands after the #, which a browser never sends to a server. A newer link changes only that. */
function useProof(): string | undefined {
  return useSyncExternalStore(
    (changed) => {
      window.addEventListener('hashchange', changed);
      return () => {
        window.removeEventListener('hashchange', changed);
      };
    },
    () => window.location.hash.slice(1),
    () => undefined, // The server doesn't know it.
  );
}

/** The link in the email to someone who was added to the staff (Figma, Admin 60 and Sales rep 13). */
export function Join(): ReactNode {
  const proof = useProof();
  // Another link is another invitation: nothing that was typed for the one before stays.
  return proof === undefined ? <Waiting /> : <Invitation key={proof} proof={proof} />;
}

const toSignIn = (
  <Link href="/sign-in" className={buttonClasses('primary', 'default')}>
    Sign in
  </Link>
);
const nothing = (event: { preventDefault: () => void }): void => {
  event.preventDefault();
};

const Waiting = (): ReactNode => (
  <AccountPage
    title="Join CredTeller"
    action={
      <Button type="submit" loading>
        Save and go on
      </Button>
    }
    onSubmit={nothing}
  >
    <Loading rows={2} />
  </AccountPage>
);

function Saved(): ReactNode {
  const signIn = useRef<HTMLAnchorElement>(null);
  const saysId = useId();
  // The button that was tapped is gone. Without this a screen reader says nothing.
  useEffect(() => {
    signIn.current?.focus();
  }, []);
  return (
    <AccountPage
      title="Your password is saved"
      action={
        <Link ref={signIn} href="/sign-in" aria-describedby={saysId} className={buttonClasses('primary', 'default')}>
          Sign in
        </Link>
      }
      onSubmit={nothing}
    >
      <p id={saysId} className="ct-body-default text-text-secondary">
        <span className="sr-only">Your password is saved. </span>
        Now sign in with your email address and this password. We send a code to that address.
      </p>
    </AccountPage>
  );
}

function Invitation({ proof }: { proof: string }): ReactNode {
  // Looking uses nothing up, so a program that opens the links in an email does no harm.
  const { data, error, refetch } = useRead(
    ['invitation', proof],
    (signal) => api('staffInvitation', { body: { proof }, signal }),
    { keep: false }, // Another link in this tab can be someone else's.
  );
  const [ended, setEnded] = useState<Trouble>();
  const [joined, setJoined] = useState(false);
  if (joined) return <Saved />;
  // Nobody types a link, so half a one is as good as none.
  const failure = error?.failure.fields.proof
    ? { ...error.failure, code: 'INVITATION_ENDED' as const }
    : error?.failure;
  const trouble = ended ?? (failure && !data ? troubleOf(failure) : undefined);
  if (trouble)
    return (
      <AccountPage
        title="Join CredTeller"
        action={trouble.code === 'INVITATION_ENDED' ? toSignIn : <Button type="submit">Try again</Button>}
        onSubmit={(event) => {
          event.preventDefault();
          refetch();
        }}
      >
        <TroubleBanner trouble={trouble} />
      </AccountPage>
    );
  if (!data) return <Waiting />;
  return (
    <Welcome
      proof={proof}
      invitation={data}
      onEnded={setEnded}
      onJoined={() => {
        setJoined(true);
      }}
    />
  );
}

interface WelcomeProps {
  proof: string;
  invitation: StaffInvitation;
  onEnded: (trouble: Trouble) => void;
  onJoined: () => void;
}

function Welcome({ proof, invitation: { name, role }, onEnded, onJoined }: WelcomeProps): ReactNode {
  const [busy, run] = useOneAtATime();
  const { fields, checked, refused } = useChosenPassword(
    SHORTEST,
    ['Password', 'Type it again'],
    busy,
    'At least 12 letters and numbers',
  );
  const [read, setRead] = useState(false);
  const [notRead, setNotRead] = useState(false);
  const [trouble, setTrouble] = useState<Trouble>();
  const whyId = useId();
  return (
    <AccountPage
      title={`Welcome, ${name.trim().split(/\s+/)[0] ?? name}`}
      action={
        <Button type="submit" loading={busy}>
          Save and go on
        </Button>
      }
      onSubmit={(event) => {
        event.preventDefault();
        const password = checked();
        setNotRead(!read);
        if (password === undefined || !read) return;
        run(async () => {
          setTrouble(undefined);
          const answer = await api('staffJoin', { body: { proof, password } });
          if (answer.ok) onJoined();
          else if (answer.code === 'INVITATION_ENDED') onEnded(troubleOf(answer));
          else if (!refused(answer)) setTrouble(troubleOf(answer));
          return undefined;
        });
      }}
    >
      <p className="ct-body-default text-text-secondary">
        Your role at CredTeller is {role}. Choose a password to start.
      </p>
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      {fields}
      <div className="flex flex-col items-start">
        <Checkbox
          label="I have read the rules for staff"
          checked={read}
          disabled={busy}
          onChange={(event) => {
            setRead(event.target.checked);
            setNotRead(false);
          }}
          aria-invalid={notRead || undefined}
          {...(notRead ? { 'aria-describedby': whyId } : {})}
        />
        {notRead ? (
          <p id={whyId} role="alert" className="ct-caption-default pb-3 text-status-error-text">
            Read the rules first, and then tick this box.
          </p>
        ) : null}
        {/* In a tab of its own, so that nothing that was typed is lost. */}
        <Link href="/rules-for-staff" target="_blank" className={LINK}>
          Read the rules<span className="sr-only"> (opens in a new tab)</span>
        </Link>
      </div>
    </AccountPage>
  );
}
