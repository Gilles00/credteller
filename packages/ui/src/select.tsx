'use client';

import { ChevronDown } from 'lucide-react';
import type { ReactNode, SelectHTMLAttributes } from 'react';

import { cn } from './cn.ts';
import { Field } from './field.tsx';
import { FIELD_BOX } from './input.tsx';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className' | 'children'> {
  label: string;
  options: readonly SelectOption[];
  placeholder?: string | undefined;
  help?: string | undefined;
  error?: string | undefined;
  id?: string | undefined;
}

// A native select: the phone shows its own wheel, the desktop its own list, and it works with a keyboard for free.
export function Select({ label, options, placeholder, help, error, id, ...props }: SelectProps): ReactNode {
  return (
    <Field label={label} help={help} error={error} id={id}>
      {({ id: fieldId, describedBy, invalid }) => (
        <div className="relative">
          <select
            id={fieldId}
            aria-invalid={invalid || undefined}
            {...(describedBy ? { 'aria-describedby': describedBy } : {})}
            className={cn(
              FIELD_BOX,
              'appearance-none pr-12',
              invalid ? 'border-status-error-solid' : 'border-border-input',
            )}
            {...props}
          >
            {placeholder === undefined ? null : (
              <option value="" disabled>
                {placeholder}
              </option>
            )}
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden
            focusable="false"
            size={20}
            strokeWidth={1.75}
            className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-icon-muted"
          />
        </div>
      )}
    </Field>
  );
}
