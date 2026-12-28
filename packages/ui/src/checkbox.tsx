'use client';

import { Check } from 'lucide-react';
import { useId, type InputHTMLAttributes, type ReactNode } from 'react';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> {
  label: string;
  help?: string | undefined;
  id?: string | undefined;
}

// The box is drawn by us (4 px corners, the colour of an action when it is ticked); the input itself is the hit area, so
// the whole 44 px is a touch target, and the keyboard ring sits on the box that can be seen.
export function Checkbox({ label, help, id, ...props }: CheckboxProps): ReactNode {
  const generated = useId();
  const boxId = id ?? generated;
  const helpId = `${boxId}-help`;
  return (
    <label htmlFor={boxId} className="flex min-h-11 cursor-pointer items-start gap-3">
      <span className="relative flex size-11 shrink-0 items-center justify-center">
        <input
          id={boxId}
          type="checkbox"
          aria-describedby={help ? helpId : undefined}
          className="peer absolute inset-0 size-full cursor-pointer appearance-none rounded-xs opacity-0 disabled:cursor-not-allowed"
          {...props}
        />
        <span
          aria-hidden
          className="pointer-events-none flex size-5 items-center justify-center rounded-xs border border-border-input bg-surface-card peer-checked:border-surface-brand peer-checked:bg-surface-brand peer-focus-visible:[box-shadow:var(--ct-focus-brand)] peer-disabled:border-border-default peer-disabled:bg-surface-disabled"
        />
        <Check
          aria-hidden
          focusable="false"
          size={16}
          strokeWidth={2.5}
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-text-on-brand opacity-0 peer-checked:opacity-100"
        />
      </span>
      <span className="flex flex-col gap-1 self-center">
        <span className="ct-body-large text-text-primary">{label}</span>
        {help ? (
          <span id={helpId} className="ct-caption-default text-text-muted">
            {help}
          </span>
        ) : null}
      </span>
    </label>
  );
}
