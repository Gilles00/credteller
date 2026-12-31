'use client';

import { useState, type ReactNode } from 'react';

import type { Answer } from '@credteller/api-client';
import { Button, Dialog } from '@credteller/ui';

import type { Confirm } from './confirm.tsx';
import { useOnceKey } from './once-key.ts';
import { TroubleBanner, troubleOf, type Trouble } from './trouble.tsx';
import { useOneAtATime } from './waiting.ts';

export interface SureProps {
  confirm: Confirm;
  onDone: () => void;
  /** Something is different from what the page says, or can be. */
  onChanged: () => void;
  onClose: () => void;
  title: string;
  /** The main button. */
  does: string;
  send: (key: string) => Promise<Answer<unknown>>;
  children: ReactNode;
}

/** A question with one button that does it. */
export function Sure({ title, does, send, confirm, onDone, onChanged, onClose, children }: SureProps): ReactNode {
  const [trouble, setTrouble] = useState<Trouble>();
  const [busy, run] = useOneAtATime();
  const { keyFor } = useOnceKey();
  const go = (): void => {
    run(async () => {
      setTrouble(undefined);
      const answer = await confirm.sure(() => send(keyFor(title)));
      if (answer === 'stopped') return undefined;
      if (answer.ok) onDone();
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
        <Button loading={busy} onClick={go}>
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
      {children}
    </Dialog>
  );
}
