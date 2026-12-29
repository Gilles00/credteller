'use client';

import type { LucideIcon } from 'lucide-react';
import { useId, type ChangeEventHandler, type InputHTMLAttributes, type ReactNode } from 'react';

import { cn } from './cn.ts';
import { Icon } from './icon.tsx';

export interface RadioProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> {
  label: string;
  help?: string | undefined;
  /** Figma's Option Card: the same radio as a card with a border, for a choice that needs a line of explanation. */
  card?: boolean | undefined;
  /** The symbol at the start of an option card. */
  icon?: LucideIcon | undefined;
  id?: string | undefined;
}

const ROW = 'min-h-11 py-3';
const CARD =
  'rounded-lg border border-border-strong bg-surface-card p-4 has-checked:border-2 has-checked:border-border-brand ' +
  'has-checked:bg-surface-brand-subtle has-focus-visible:[box-shadow:var(--ct-focus-brand)]';

// The input is invisible and covers the whole row or card, so all of it is the touch target.
export function Radio({ label, help, card = false, icon, id, ...props }: RadioProps): ReactNode {
  const generated = useId();
  const radioId = id ?? generated;
  const helpId = `${radioId}-help`;
  // Only the label names it: the help is read out after it, once.
  const labelId = `${radioId}-label`;
  return (
    <label htmlFor={radioId} className={cn('group relative flex items-start gap-3', card ? CARD : ROW)}>
      <input
        id={radioId}
        type="radio"
        aria-labelledby={labelId}
        aria-describedby={help ? helpId : undefined}
        className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0 disabled:cursor-not-allowed"
        {...props}
      />
      {card && icon ? <Icon icon={icon} className="shrink-0 text-icon-default" /> : null}
      <span
        aria-hidden
        className={cn(
          'border-mark flex size-5 shrink-0 items-center justify-center rounded-full border-border-input bg-surface-card group-has-checked:border-2 group-has-checked:border-border-brand group-has-disabled:border-border-default group-has-disabled:bg-surface-disabled',
          card ? 'order-last' : 'group-has-focus-visible:[box-shadow:var(--ct-focus-brand)]',
        )}
      >
        <span className="size-2.5 rounded-full bg-surface-brand opacity-0 group-has-checked:opacity-100" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span id={labelId} className={cn(card ? 'ct-label-default' : 'ct-body-default', 'text-text-primary')}>
          {label}
        </span>
        {help ? (
          <span id={helpId} className={cn(card ? 'ct-body-default' : 'ct-caption-default', 'text-text-secondary')}>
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
  icon?: LucideIcon | undefined;
  disabled?: boolean | undefined;
}

export interface RadioGroupProps {
  legend: string;
  name?: string | undefined;
  options: readonly RadioOption[];
  /** Shows each option as a card (Figma's Option Card). */
  cards?: boolean | undefined;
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
  cards = false,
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
      <legend className="ct-body-default-medium mb-2 p-0 text-text-primary">{legend}</legend>
      <div className={cn('flex flex-col', cards && 'gap-3')}>
        {options.map((option) => (
          <Radio
            key={option.value}
            name={groupName}
            value={option.value}
            label={option.label}
            help={option.help}
            icon={option.icon}
            card={cards}
            disabled={disabled || option.disabled}
            {...(value === undefined
              ? defaultValue === undefined
                ? {}
                : { defaultChecked: defaultValue === option.value }
              : { checked: value === option.value })}
            {...(onChange ? { onChange } : value === undefined ? {} : { readOnly: true })}
          />
        ))}
      </div>
      {error ? (
        <p id={messageId} className="ct-caption-default text-status-error-text">
          {error}
        </p>
      ) : help ? (
        <p id={messageId} className="ct-caption-default text-text-secondary">
          {help}
        </p>
      ) : null}
    </fieldset>
  );
}
