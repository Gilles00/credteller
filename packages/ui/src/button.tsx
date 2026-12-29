'use client';

import { LoaderCircle } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

import { buttonClasses, type ButtonSize, type ButtonVariant } from './button-classes.ts';
import { cn } from './cn.ts';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner and stops a second tap while the first one is still being saved. The button keeps the focus. */
  loading?: boolean;
  children: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'default',
  loading = false,
  disabled = false,
  type = 'button',
  className,
  onClick,
  children,
  ...props
}: ButtonProps): ReactNode {
  return (
    <button
      type={type}
      disabled={disabled}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      className={cn(buttonClasses(variant, size), className)}
      onClick={(event) => {
        // Also stops the form that this button would send, with a tap or with Enter in a field.
        if (loading) event.preventDefault();
        else onClick?.(event);
      }}
      {...props}
    >
      {loading ? (
        <LoaderCircle aria-hidden focusable="false" strokeWidth={1.75} className="size-5 animate-spin" />
      ) : null}
      {children}
    </button>
  );
}
