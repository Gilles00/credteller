'use client';

import { useId, type ReactNode } from 'react';

import { cn } from './cn.ts';

export const CODE_LENGTH = 6;
const PLACES = [0, 1, 2, 3, 4, 5];

const digitsOf = (text: string): string => text.replaceAll(/[^0-9]/g, '');

export interface CodeFieldProps {
  /** For a screen reader: the boxes have no words of their own. */
  label: string;
  /** At most six digits. */
  value: string;
  onChange: (digits: string) => void;
  error?: string | undefined;
  autoFocus?: boolean | undefined;
}

// Figma draws six boxes (Lender sign-up 2, 2a, 16, 18). It is one field, invisible and over all of them, so that a phone can
// fill the code in, a paste works, and a screen reader reads one thing. The email writes the code as "482 193".
export function CodeField({ label, value, onChange, error, autoFocus }: CodeFieldProps): ReactNode {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-4">
      <div className="group relative">
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus={autoFocus}
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="ct-body-large absolute inset-0 size-full cursor-text appearance-none opacity-0"
          onChange={(event) => {
            const typed = digitsOf(event.target.value);
            // After a wrong code the next digit begins a new one.
            onChange(typed.slice(error && typed.length > CODE_LENGTH ? CODE_LENGTH : 0).slice(0, CODE_LENGTH));
          }}
          onPaste={(event) => {
            const pasted = digitsOf(event.clipboardData.getData('text'));
            if (pasted.length !== CODE_LENGTH) return;
            event.preventDefault();
            onChange(pasted);
          }}
          onSelect={({ currentTarget }) => {
            // Nobody sees where the cursor is, so it stays at the end.
            const { selectionStart, value: all } = currentTarget;
            if (selectionStart !== all.length) currentTarget.setSelectionRange(all.length, all.length);
          }}
        />
        <div aria-hidden className="flex gap-2">
          {PLACES.map((place) => (
            <span
              key={place}
              className={cn(
                'ct-heading-h3 flex h-14 min-w-0 flex-1 items-center justify-center rounded-sm bg-surface-card text-text-primary',
                error ? 'border-2 border-status-error-solid' : 'border border-border-input',
                // Where one is: amber, and around the red of an error the ring that every field has.
                place === Math.min(value.length, CODE_LENGTH - 1) &&
                  (error
                    ? 'group-focus-within:[box-shadow:var(--ct-focus-brand)]'
                    : 'group-focus-within:border-2 group-focus-within:border-border-focus'),
              )}
            >
              {value[place]}
            </span>
          ))}
        </div>
      </div>
      {error ? (
        <p id={errorId} role="alert" className="ct-body-default-medium text-status-error-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}
