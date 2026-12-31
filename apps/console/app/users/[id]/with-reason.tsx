'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { TroubleBanner, troubleOf, useOnceKey, useOneAtATime, type Confirm, type Trouble } from '@credteller/account';
import type { Answer } from '@credteller/api-client';
import { Button, Dialog, Input } from '@credteller/ui';

export interface WithReasonProps {
  confirm: Confirm;
  onDone: () => void;
  /** Something is different from what the page says, or can be. */
  onChanged: () => void;
  onClose: () => void;
  title: string;
  /** The main button. */
  does: string;
  /** What is chosen above the reason. Another choice is another request, with a key of its own. */
  chosen?: string;
  /** Not yet: something above the reason has to be chosen first. */
  notYet?: boolean;
  send: (reason: string, key: string) => Promise<Answer<unknown>>;
  /** Above the reason: the text, and what there is to choose. */
  children: (busy: boolean) => ReactNode;
  /** Below the reason: what follows from it. */
  after?: ReactNode;
}

/** Something about a member of staff that needs a reason (R19): Figma, Admin 32 and 33. */
export function WithReason({
  confirm,
  onDone,
  onChanged,
  onClose,
  title,
  does,
  chosen = '',
  notYet = false,
  send,
  children,
  after,
}: WithReasonProps): ReactNode {
  const [reason, setReason] = useState('');
  const [wrong, setWrong] = useState<string>();
  const [trouble, setTrouble] = useState<Trouble>();
  const [busy, run] = useOneAtATime();
  const { keyFor } = useOnceKey();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  // The field gets the cursor, so that a screen reader reads out why.
  useEffect(() => {
    if (wrong) form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
  }, [wrong]);

  const go = (): void => {
    const typed = reason.trim();
    if (typed === '') {
      setWrong('Type the reason.');
      return;
    }
    run(async () => {
      setTrouble(undefined);
      const answer = await confirm.sure(() => send(typed, keyFor([chosen, typed])));
      if (answer === 'stopped') return undefined;
      if (answer.ok) onDone();
      else if (answer.fields.reason) setWrong('Type the reason in plain words.');
      else {
        setTrouble(troubleOf(answer));
        onChanged();
      }
      return undefined;
    });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      busy={busy}
      title={title}
      primary={
        <Button type="submit" form={formId} loading={busy} disabled={notYet}>
          {does}
        </Button>
      }
      secondary={
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      }
    >
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      <form
        ref={form}
        id={formId}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          go();
        }}
      >
        {children(busy)}
        <Input
          label="Reason (kept in the audit log)"
          autoComplete="off"
          maxLength={500}
          readOnly={busy}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            setWrong(undefined);
          }}
          error={wrong}
        />
      </form>
      {after}
    </Dialog>
  );
}
