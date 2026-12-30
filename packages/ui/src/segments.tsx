'use client';

import { useId, type ReactNode } from 'react';

import { cn } from './cn.ts';

export interface Segment<Value extends string> {
  value: Value;
  label: string;
}

export interface SegmentsProps<Value extends string> {
  /** The question, for a screen reader: "Collections and receipts". It stands beside this on the page. */
  legend: string;
  /** The id of a line that says more about it. */
  describedBy?: string | undefined;
  options: readonly Segment<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  disabled?: boolean | undefined;
}

// Figma's Access Level: a grey bar with two or three words, and a dark one for what is chosen. They are radios, so the arrow
// keys move between them. Each is 32 px tall as drawn, and its touch target 44 px.
export function Segments<Value extends string>({
  legend,
  describedBy,
  options,
  value,
  onChange,
  disabled = false,
}: SegmentsProps<Value>): ReactNode {
  const name = useId();
  return (
    <fieldset
      disabled={disabled}
      aria-describedby={describedBy}
      className="shrink-0 rounded-full border-0 bg-surface-subtle p-1"
    >
      <legend className="sr-only">{legend}</legend>
      <div className="flex items-center">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              'ct-caption-medium relative rounded-full px-3 py-2 text-text-secondary',
              'has-checked:bg-surface-inverse has-checked:text-text-inverse has-focus-visible:[box-shadow:var(--ct-focus-brand)]',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => {
                onChange(option.value);
              }}
              className="absolute inset-x-0 -inset-y-1.5 cursor-pointer appearance-none opacity-0 disabled:cursor-not-allowed"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
