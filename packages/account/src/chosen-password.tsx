'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';

import type { Failure } from '@credteller/api-client';
import { missingIn } from '@credteller/core/password';
import { wordsFor } from '@credteller/core/words';
import { Input } from '@credteller/ui';

export interface ChosenPassword {
  /** What was typed so far. */
  password: string;
  /** The two fields. */
  fields: ReactNode;
  /** The password when it can be sent. If not, the fields say why. */
  checked: () => string | undefined;
  /** Whether the API refused the password itself. Then the field says why. */
  refused: (failure: Failure) => boolean;
}

/** A new password, typed twice. */
export function useChosenPassword(
  shortest: number,
  labels: readonly [first: string, again: string],
  busy: boolean,
  help?: string,
): ChosenPassword {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string>();
  const [differs, setDiffers] = useState(false);
  const [firstId, againId] = [useId(), useId()];
  // The field to change gets the cursor once it says what is wrong, so that a screen reader reads that out.
  const [toChange, setToChange] = useState<{ id: string }>();
  useEffect(() => {
    if (toChange) document.getElementById(toChange.id)?.focus();
  }, [toChange]);
  return {
    password,
    fields: (
      <>
        <Input
          id={firstId}
          label={labels[0]}
          type="password"
          autoComplete="new-password"
          readOnly={busy}
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setError(undefined);
            setDiffers(false);
          }}
          help={help}
          error={error}
        />
        <Input
          id={againId}
          label={labels[1]}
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
      </>
    ),
    checked: () => {
      const missing = missingIn(password, shortest);
      setError(missing === '' ? undefined : missing);
      setDiffers(missing === '' && again !== password);
      if (missing === '' && again === password) return password;
      setToChange({ id: missing === '' ? againId : firstId });
      return undefined;
    },
    refused: (failure) => {
      const { title, text } = wordsFor(failure.code);
      const why = failure.code === 'LEAKED_PASSWORD' ? `${title}. ${text}` : failure.fields.password?.join(' ');
      if (why === undefined) return false;
      setError(why);
      setToChange({ id: firstId });
      return true;
    },
  };
}
