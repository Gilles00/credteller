'use client';

import { useId, useState, type ReactNode } from 'react';

import { cn } from './cn.ts';

export interface SwitchProps {
  label: string;
  help?: string | undefined;
  checked?: boolean | undefined;
  defaultChecked?: boolean | undefined;
  onCheckedChange?: ((checked: boolean) => void) | undefined;
  disabled?: boolean | undefined;
  /** A hidden field, so the switch travels with a normal form. */
  name?: string | undefined;
  id?: string | undefined;
}

// A button with role="switch": space and enter change it, its state is read out, and its 44 px stays easy to hit.
export function Switch({
  label,
  help,
  checked,
  defaultChecked = false,
  onCheckedChange,
  disabled = false,
  name,
  id,
}: SwitchProps): ReactNode {
  const generated = useId();
  const switchId = id ?? generated;
  const [on, setOn] = useState(defaultChecked);
  const isOn = checked ?? on;
  const helpId = `${switchId}-help`;

  function toggle(): void {
    const next = !isOn;
    setOn(next);
    onCheckedChange?.(next);
  }

  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={switchId} className="ct-body-default cursor-pointer text-text-primary">
          {label}
        </label>
        {help ? (
          <span id={helpId} className="ct-caption-default text-text-secondary">
            {help}
          </span>
        ) : null}
      </div>
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={isOn}
        aria-describedby={help ? helpId : undefined}
        disabled={disabled}
        onClick={toggle}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full disabled:cursor-not-allowed"
      >
        <span
          className={cn(
            'flex h-6 w-11 items-center rounded-full p-0.5 transition-colors',
            disabled ? 'bg-surface-disabled' : isOn ? 'bg-surface-brand' : 'bg-border-strong',
          )}
        >
          <span
            className={cn('size-5 rounded-full bg-surface-card shadow-1 transition-transform', isOn && 'translate-x-5')}
          />
        </span>
      </button>
      {name ? <input type="hidden" name={name} value={isOn ? 'true' : 'false'} disabled={disabled} /> : null}
    </div>
  );
}
