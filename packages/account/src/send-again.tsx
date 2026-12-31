'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import type { Answer, Failure } from '@credteller/api-client';
import { firstName } from '@credteller/core/text';
import { dayAndTime } from '@credteller/core/when';
import { wordsFor } from '@credteller/core/words';
import { Banner, Button, Dialog, Facts, Input } from '@credteller/ui';

import type { Confirm } from './confirm.tsx';
import { whatHappened, type Invitation } from './invitation.ts';
import { useOnceKey } from './once-key.ts';
import { TroubleBanner, troubleOf, type Trouble } from './trouble.tsx';
import { useOneAtATime } from './waiting.ts';

export interface SendAgainProps {
  /** Who is invited. */
  name: string;
  invitation: Invitation;
  again: (body: { email: string }, key: string) => Promise<Answer<unknown>>;
  cancel: (key: string) => Promise<Answer<unknown>>;
  /** What else is true for as long as they are invited. */
  note?: string;
  confirm: Confirm;
  onSent: (email: string) => void;
  onCancelled: () => void;
  onChanged: () => void;
  onClose: () => void;
}

const NO_EMAIL = 'Type their email address, such as name@example.com.';

/** Figma, Users and roles 3a, for a lender's users and for CredTeller's staff. It opens for everyone who is invited, so the title says what became of the email. */
export function SendAgain({
  name,
  invitation,
  again,
  cancel,
  note,
  confirm,
  onSent,
  onCancelled,
  onChanged,
  onClose,
}: SendAgainProps): ReactNode {
  const [email, setEmail] = useState(invitation.email);
  const [wrong, setWrong] = useState<string>();
  const [trouble, setTrouble] = useState<Trouble>();
  const [busy, run] = useOneAtATime();
  const sending = useOnceKey();
  const cancelling = useOnceKey();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  // The field that is wrong gets the cursor, so that a screen reader reads out why.
  useEffect(() => {
    if (wrong) form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
  }, [wrong]);
  const first = firstName(name);
  const cameBack = invitation.delivery === 'did_not_arrive';

  const refused = (failure: Failure): void => {
    if (failure.code === 'EMAIL_IN_USE') {
      const { title, text } = wordsFor(failure.code);
      setWrong(`${title}. ${text}`);
    } else if (failure.fields.email) setWrong(NO_EMAIL);
    else setTrouble(troubleOf(failure));
    // They joined meanwhile, or are gone. The list behind this says it.
    if (failure.code === 'CONFLICT') onChanged();
  };

  const send = (): void => {
    const body = { email: email.trim() };
    if (body.email === '') {
      setWrong(NO_EMAIL);
      return;
    }
    run(async () => {
      setTrouble(undefined);
      const answer = await confirm.sure(() => again(body, sending.keyFor(body)));
      if (answer === 'stopped') return undefined;
      if (answer.ok) onSent(body.email);
      else refused(answer);
      return undefined;
    });
  };

  const stop = (): void => {
    run(async () => {
      setTrouble(undefined);
      const answer = await confirm.sure(() => cancel(cancelling.keyFor(name)));
      if (answer === 'stopped') return undefined;
      if (answer.ok) onCancelled();
      else refused(answer);
      return undefined;
    });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      busy={busy}
      cross
      title={cameBack ? 'The email did not arrive' : 'Send the invitation again'}
      primary={
        <Button type="submit" form={formId} loading={busy}>
          Send again
        </Button>
      }
      secondary={
        <Button variant="secondary" disabled={busy} onClick={stop}>
          Cancel the invitation
        </Button>
      }
    >
      <p className="ct-body-default text-text-secondary">Check the address, then send the invitation again.</p>
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      <Facts
        facts={[
          { label: 'Sent', value: dayAndTime(invitation.sent_at) },
          { label: 'To', value: invitation.email },
          { label: 'What happened', value: whatHappened(invitation) },
        ]}
      />
      <form
        ref={form}
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <Input
          label="Email"
          type="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          readOnly={busy}
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setWrong(undefined);
          }}
          error={wrong}
        />
      </form>
      <Banner title="The old link stops working">
        {first} can join only with the newest link.{note ? ` ${note}` : ''}
      </Banner>
    </Dialog>
  );
}
