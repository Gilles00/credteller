'use client';

import { Check } from 'lucide-react';
import { useId, type InputHTMLAttributes, type ReactNode } from 'react';

import { Icon } from './icon.tsx';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> {
  label: string;
  help?: string | undefined;
  id?: string | undefined;
}

// Figma Checkbox: a 20 px box, 12 px, then the words. The input itself is invisible and covers the whole row, so all of
// it (at least 44 px tall) is the touch target, and the keyboard ring sits on the box that can be seen.
export function Checkbox({ label, help, id, ...props }: CheckboxProps): ReactNode {
  const generated = useId();
  const boxId = id ?? generated;
  const helpId = `${boxId}-help`;
  // Only the label names it: the help is read out after it, once.
  const labelId = `${boxId}-label`;
  return (
    <label htmlFor={boxId} className="group relative flex min-h-11 items-start gap-3 py-3">
      <input
        id={boxId}
        type="checkbox"
        aria-labelledby={labelId}
        aria-describedby={help ? helpId : undefined}
        className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0 disabled:cursor-not-allowed"
        {...props}
      />
      <span
        aria-hidden
        className="border-mark flex size-5 shrink-0 items-center justify-center rounded-xs border-border-input bg-surface-card group-has-checked:border-surface-brand group-has-checked:bg-surface-brand group-has-disabled:border-border-default group-has-disabled:bg-surface-disabled group-has-focus-visible:[box-shadow:var(--ct-focus-brand)]"
      >
        <Icon icon={Check} size={14} className="text-text-on-brand opacity-0 group-has-checked:opacity-100" />
      </span>
      <span className="flex flex-col gap-1">
        <span id={labelId} className="ct-body-default text-text-primary">
          {label}
        </span>
        {help ? (
          <span id={helpId} className="ct-caption-default text-text-secondary">
            {help}
          </span>
        ) : null}
      </span>
    </label>
  );
}
