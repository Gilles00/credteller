'use client';

import { Search, X } from 'lucide-react';
import { useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';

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

// Figma Search Field: a soft grey pill, 48 px tall, with the symbol inside. The clear button appears only when there is
// something to clear, has a name of its own, and gives the focus back to the field.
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
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(defaultValue ?? '');
  const text = value ?? typed;

  function clear(): void {
    setTyped('');
    onChange?.('');
    onClear?.();
    field.current?.focus();
  }

  return (
    <div className="relative">
      <Search
        aria-hidden
        focusable="false"
        size={20}
        strokeWidth={1.75}
        className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-icon-default"
      />
      <input
        ref={field}
        id={fieldId}
        type="search"
        role="searchbox"
        aria-label={label}
        placeholder={label}
        // A browser on a shared computer keeps no list of whom someone looked for.
        autoComplete="off"
        className="ct-body-large h-12 w-full rounded-full bg-surface-subtle px-11 text-text-primary placeholder:text-text-secondary disabled:cursor-not-allowed disabled:text-text-disabled [&::-webkit-search-cancel-button]:appearance-none"
        value={text}
        onChange={(event) => {
          setTyped(event.target.value);
          onChange?.(event.target.value);
        }}
        {...props}
      />
      {text === '' || props.disabled ? null : (
        <button
          type="button"
          aria-label="Clear search"
          onClick={clear}
          className="absolute right-1 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-icon-default hover:bg-surface-subtle"
        >
          <X aria-hidden focusable="false" size={20} strokeWidth={1.75} />
        </button>
      )}
    </div>
  );
}
