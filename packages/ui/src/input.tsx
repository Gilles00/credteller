'use client';

import type { InputHTMLAttributes, ReactNode } from 'react';

import { cn } from './cn.ts';
import { Field } from './field.tsx';

// Figma Input: 48 px tall, 16 px side padding, 16 px text — which also stops iPhones zooming in on focus
// (docs/mvp-spec/12-design-foundations.md §5). The border is 1 px, and 2 px in amber with focus or in red with an error.
export const FIELD_BOX =
  'ct-body-large h-12 w-full rounded-md bg-surface-card px-4 text-text-primary placeholder:text-text-muted ' +
  'focus:border-2 focus:border-border-focus disabled:cursor-not-allowed disabled:border-border-default disabled:bg-surface-disabled ' +
  'disabled:text-text-disabled';

export const fieldBorder = (invalid: boolean): string =>
  invalid ? 'border-2 border-status-error-solid' : 'border border-border-input';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className'> {
  label: string;
  help?: string | undefined;
  error?: string | undefined;
  id?: string | undefined;
}

export function Input({ label, help, error, id, ...props }: InputProps): ReactNode {
  return (
    <Field label={label} help={help} error={error} id={id}>
      {({ id: fieldId, describedBy, invalid }) => (
        <input
          id={fieldId}
          aria-invalid={invalid || undefined}
          {...(describedBy ? { 'aria-describedby': describedBy } : {})}
          className={cn(FIELD_BOX, fieldBorder(invalid))}
          {...props}
        />
      )}
    </Field>
  );
}
