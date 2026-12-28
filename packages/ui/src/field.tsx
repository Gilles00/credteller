'use client';

import { useId, type ReactNode } from 'react';

// One label, control, help or error, linked the way a screen reader expects: the label names the control, and the help
// or the error is what describes it. An error replaces the help, so the message the user needs is the one read out.
export interface FieldControl {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
}

export interface FieldProps {
  label: string;
  help?: string | undefined;
  error?: string | undefined;
  id?: string | undefined;
  children: (control: FieldControl) => ReactNode;
}

export function Field({ label, help, error, id, children }: FieldProps): ReactNode {
  const generated = useId();
  const fieldId = id ?? generated;
  const helpId = `${fieldId}-help`;
  const errorId = `${fieldId}-error`;
  const describedBy = error ? errorId : help ? helpId : undefined;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={fieldId} className="ct-body-default-medium text-text-primary">
        {label}
      </label>
      {children({ id: fieldId, describedBy, invalid: Boolean(error) })}
      {error ? (
        <p id={errorId} className="ct-caption-default text-status-error-text">
          {error}
        </p>
      ) : help ? (
        <p id={helpId} className="ct-caption-default text-text-secondary">
          {help}
        </p>
      ) : null}
    </div>
  );
}
