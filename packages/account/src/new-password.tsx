'use client';

import { Check, Circle } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { passwordRules } from '@credteller/core/password';
import { AccountPage, Button, Icon } from '@credteller/ui';

import type { StepProps } from './after-code.tsx';
import { useChosenPassword } from './chosen-password.tsx';
import type { Kind } from './kind.ts';
import { TroubleBanner, troubleOf, type Trouble } from './trouble.tsx';

export interface NewPasswordProps extends StepProps {
  kind: Kind;
  /** It came with the right code, and the API needs it back. */
  ticket: string | undefined;
}

/** Figma, Lender sign-up 19. The API signs them out everywhere else. */
export function NewPassword({
  kind: { calls, shortestPassword },
  ticket,
  goOn,
  onRestart,
  onBack,
  oneAtATime: [busy, run],
}: NewPasswordProps): ReactNode {
  const { password, fields, checked, refused } = useChosenPassword(
    shortestPassword,
    ['New password', 'Confirm password'],
    busy,
  );
  const [trouble, setTrouble] = useState<Trouble>();

  const save = (): void => {
    const chosen = checked();
    if (chosen === undefined) return;
    run(async () => {
      setTrouble(undefined);
      const answer = await calls.newPassword(chosen, ticket);
      if (answer.ok) return goOn(answer.data);
      if (answer.code === 'CODE_ENDED') onRestart(troubleOf(answer));
      else if (!refused(answer)) setTrouble(troubleOf(answer));
      return undefined;
    });
  };

  return (
    <AccountPage
      title="Set a new password"
      back={{ label: 'Change email', onBack }}
      action={
        <Button type="submit" loading={busy}>
          Save and sign in
        </Button>
      }
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <p className="ct-body-default text-text-secondary">
        Choose a password you haven&apos;t used before. We&apos;ll sign you out everywhere else.
      </p>
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      {fields}
      <ul className="flex flex-col gap-2">
        {passwordRules(password, shortestPassword).map(({ words, met }) => (
          <li key={words} className="ct-caption-default flex items-center gap-2 text-text-secondary">
            <Icon
              icon={met ? Check : Circle}
              size={16}
              className={met ? 'text-status-success-text' : 'text-icon-muted'}
            />
            {words}
            {met ? <span className="sr-only">: yes</span> : null}
          </li>
        ))}
      </ul>
    </AccountPage>
  );
}
