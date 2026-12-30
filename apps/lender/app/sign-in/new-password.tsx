'use client';

import { Check, Circle } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { createApi } from '@credteller/api-client';
import { missingIn, passwordRules } from '@credteller/core/password';
import { wordsFor } from '@credteller/core/words';
import { AccountPage, Button, Icon, Input } from '@credteller/ui';

import type { GoOn } from './after-code.tsx';
import { TroubleBanner, troubleOf, type Trouble } from './trouble.tsx';
import { useWhenOver, type OneAtATime } from './waiting.ts';

const api = createApi('/api/v1');

// How long the API waits for it after the code.
const MOST = 15 * 60 * 1000;

export interface NewPasswordProps {
  goOn: GoOn;
  /** It took too long, so back to the start. */
  onRestart: (trouble: Trouble) => void;
  /** Someone wants to go back. */
  onBack: () => void;
  oneAtATime: OneAtATime;
}

/** Figma, Lender sign-up 19. The API signs them out everywhere else. */
export function NewPassword({ goOn, onRestart, onBack, oneAtATime: [busy, run] }: NewPasswordProps): ReactNode {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [refused, setRefused] = useState<string>();
  const [differs, setDiffers] = useState(false);
  const [trouble, setTrouble] = useState<Trouble>();
  const [until] = useState(() => Date.now() + MOST);
  // What was typed doesn't stay on a page that nobody uses any more.
  useWhenOver(busy ? undefined : until, () => {
    onRestart({ code: 'CODE_ENDED', until: undefined });
  });

  const save = (): void => {
    const missing = missingIn(password);
    setRefused(missing === '' ? undefined : missing);
    setDiffers(missing === '' && again !== password);
    if (missing !== '' || again !== password) return;
    run(async () => {
      setTrouble(undefined);
      const answer = await api('newPassword', { body: { password } });
      if (answer.ok) return goOn(answer.data);
      const { title, text } = wordsFor(answer.code);
      if (answer.code === 'CODE_ENDED') onRestart(troubleOf(answer));
      else if (answer.code === 'LEAKED_PASSWORD') setRefused(`${title}. ${text}`);
      else if (answer.fields.password) setRefused(answer.fields.password.join(' '));
      else setTrouble(troubleOf(answer));
      return undefined;
    });
  };

  return (
    <AccountPage
      title="Set a new password"
      back={{ label: 'Change email', onlyOnPhone: true, onBack }}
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
      <Input
        label="New password"
        type="password"
        autoComplete="new-password"
        readOnly={busy}
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
          setRefused(undefined);
          setDiffers(false);
        }}
        error={refused}
      />
      <Input
        label="Confirm password"
        type="password"
        autoComplete="new-password"
        readOnly={busy}
        value={again}
        onChange={(event) => {
          setAgain(event.target.value);
          setDiffers(false);
        }}
        error={differs ? "The two passwords aren't the same." : undefined}
      />
      <ul className="flex flex-col gap-2">
        {passwordRules(password).map(({ words, met }) => (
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
