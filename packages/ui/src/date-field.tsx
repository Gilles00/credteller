'use client';

import type { InputHTMLAttributes, ReactNode } from 'react';

import { cn } from './cn.ts';
import { Field } from './field.tsx';
import { FIELD_BOX, fieldBorder } from './input.tsx';

export interface DateFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> {
  label: string;
  help?: string | undefined;
  error?: string | undefined;
  id?: string | undefined;
}

// A native date field: the phone and the desktop each show their own picker, and the value is always YYYY-MM-DD.
export function DateField({ label, help, error, id, ...props }: DateFieldProps): ReactNode {
  return (
    <Field label={label} help={help} error={error} id={id}>
      {({ id: fieldId, describedBy, invalid }) => (
        <input
          id={fieldId}
          type="date"
          aria-invalid={invalid || undefined}
          {...(describedBy ? { 'aria-describedby': describedBy } : {})}
          className={cn(FIELD_BOX, fieldBorder(invalid))}
          {...props}
        />
      )}
    </Field>
  );
}
