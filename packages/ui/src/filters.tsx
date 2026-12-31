'use client';

import { useId, type ReactNode } from 'react';

import { Chip } from './tabs.tsx';

export interface Filter<Value extends string> {
  value: Value;
  /** With how many there are: "Active 10". */
  label: string;
}

export interface FiltersProps<Value extends string> {
  /** What they choose, for a screen reader: "Which users". */
  legend: string;
  options: readonly Filter<Value>[];
  value: Value;
  onChange: (value: Value) => void;
}

// The chips beside a search field (Figma, Admin 28). They look like tabs, but only make one list shorter, so they are radios:
// the arrow keys move between them. The chip is 38 px tall, and its touch target 44 px.
export function Filters<Value extends string>({ legend, options, value, onChange }: FiltersProps<Value>): ReactNode {
  const name = useId();
  return (
    <fieldset className="-m-1 min-w-0 overflow-x-auto border-0 p-1">
      <legend className="sr-only">{legend}</legend>
      <div className="flex gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="relative flex min-h-11 shrink-0 items-center rounded-full has-focus-visible:[box-shadow:var(--ct-focus-brand)]"
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => {
                onChange(option.value);
              }}
              className="absolute inset-0 cursor-pointer appearance-none opacity-0"
            />
            <Chip open={value === option.value}>{option.label}</Chip>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
