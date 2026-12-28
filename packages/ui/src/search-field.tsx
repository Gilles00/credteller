'use client';

import { Search, X } from 'lucide-react';
import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';

import { cn } from './cn.ts';
import { FIELD_BOX } from './input.tsx';

export interface SearchFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'className' | 'value' | 'defaultValue' | 'onChange'
> {
  /** Read out for the field; "Search" when there is no visible label. */
  label?: string | undefined;
  value?: string | undefined;
  defaultValue?: string | undefined;
  /** The text as it changes; an empty string when the clear button is pressed. */
  onChange?: ((value: string) => void) | undefined;
  onClear?: (() => void) | undefined;
  id?: string | undefined;
}

// Used on every list and wherever a borrower is chosen. The search icon sits in the field; the clear button appears
// only when there is something to clear, and has a name of its own.
export function SearchField({
  label = 'Search',
  value,
  defaultValue,
  onChange,
  onClear,
  id,
  ...props
}: SearchFieldProps): ReactNode {
  const generated = useId();
  const fieldId = id ?? generated;
  const [typed, setTyped] = useState(defaultValue ?? '');
  const text = value ?? typed;

  function clear(): void {
    setTyped('');
    onChange?.('');
    onClear?.();
  }

  return (
    <div className="relative">
      <Search
        aria-hidden
        focusable="false"
        size={20}
        strokeWidth={1.75}
        className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-icon-muted"
      />
      <input
        id={fieldId}
        type="search"
        role="searchbox"
        aria-label={label}
        placeholder={label}
        className={cn(FIELD_BOX, 'rounded-full pl-12 pr-12 [&::-webkit-search-cancel-button]:appearance-none')}
        {...(value === undefined ? (defaultValue === undefined ? {} : { defaultValue }) : { value })}
        onChange={(event) => {
          setTyped(event.target.value);
          onChange?.(event.target.value);
        }}
        {...props}
      />
      {text === '' ? null : (
        <button
          type="button"
          aria-label="Clear search"
          onClick={clear}
          className="absolute right-0 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-icon-default hover:bg-surface-subtle"
        >
          <X aria-hidden focusable="false" size={20} strokeWidth={1.75} />
        </button>
      )}
    </div>
  );
}
