'use client';

import { useId, type ChangeEventHandler, type InputHTMLAttributes, type ReactNode } from 'react';

export interface RadioProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> {
  label: string;
  help?: string | undefined;
  id?: string | undefined;
}

export function Radio({ label, help, id, ...props }: RadioProps): ReactNode {
  const generated = useId();
  const radioId = id ?? generated;
  const helpId = `${radioId}-help`;
  return (
    <label htmlFor={radioId} className="flex min-h-11 cursor-pointer items-start gap-3">
      <span className="relative flex size-11 shrink-0 items-center justify-center">
        <input
          id={radioId}
          type="radio"
          aria-describedby={help ? helpId : undefined}
          className="peer absolute inset-0 size-full cursor-pointer appearance-none rounded-full opacity-0 disabled:cursor-not-allowed"
          {...props}
        />
        <span
          aria-hidden
          className="pointer-events-none flex size-5 items-center justify-center rounded-full border border-border-input bg-surface-card peer-checked:border-surface-brand peer-focus-visible:[box-shadow:var(--ct-focus-brand)] peer-disabled:border-border-default peer-disabled:bg-surface-disabled"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-text-on-brand opacity-0 peer-checked:opacity-100"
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

export interface RadioOption {
  value: string;
  label: string;
  help?: string | undefined;
  disabled?: boolean | undefined;
}

export interface RadioGroupProps {
  legend: string;
  name?: string | undefined;
  options: readonly RadioOption[];
  value?: string | undefined;
  defaultValue?: string | undefined;
  onChange?: ChangeEventHandler<HTMLInputElement> | undefined;
  help?: string | undefined;
  error?: string | undefined;
  disabled?: boolean | undefined;
}

// A group of radios is one question with one answer: a fieldset and legend give it that name for a screen reader.
export function RadioGroup({
  legend,
  name,
  options,
  value,
  defaultValue,
  onChange,
  help,
  error,
  disabled = false,
}: RadioGroupProps): ReactNode {
  const generated = useId();
  const groupName = name ?? generated;
  const messageId = `${groupName}-${error ? 'error' : 'help'}`;
  return (
    <fieldset
      aria-describedby={error || help ? messageId : undefined}
      className="flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      <legend className="ct-label-default p-0 text-text-primary">{legend}</legend>
      <div className="flex flex-col">
        {options.map((option) => (
          <Radio
            key={option.value}
            name={groupName}
            value={option.value}
            label={option.label}
            help={option.help}
            disabled={disabled || option.disabled}
            {...(value === undefined
              ? defaultValue === undefined
                ? {}
                : { defaultChecked: defaultValue === option.value }
              : { checked: value === option.value })}
            {...(onChange ? { onChange } : {})}
          />
        ))}
      </div>
      {error ? (
        <p id={messageId} className="ct-caption-default text-status-error-text">
          {error}
        </p>
      ) : help ? (
        <p id={messageId} className="ct-caption-default text-text-muted">
          {help}
        </p>
      ) : null}
    </fieldset>
  );
}
