'use client';

import type { LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

import { cn } from './cn.ts';
import { Icon, type IconSize } from './icon.tsx';
import type { ButtonVariant } from './button-classes.ts';

// A button with only a symbol. It has no visible words, so it always carries a name for a screen reader.
const BASE =
  'inline-flex shrink-0 items-center justify-center rounded-full transition-colors ' +
  'disabled:cursor-not-allowed disabled:border-border-default disabled:bg-surface-disabled disabled:text-text-disabled';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-surface-brand text-text-on-brand hover:bg-surface-brand-hover active:bg-surface-brand-hover',
  secondary: 'border border-border-strong bg-surface-card text-icon-default hover:bg-surface-subtle',
  ghost: 'text-icon-default hover:bg-surface-subtle',
  danger: 'border border-status-error-solid bg-surface-card text-status-error-text hover:bg-status-error-surface',
};

const SIZES = {
  default: { button: 'size-12', icon: 24 as IconSize },
  small: { button: 'size-11', icon: 20 as IconSize },
};

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> {
  icon: LucideIcon;
  /** The name of the action, read out by a screen reader: "Close", "More actions". */
  label: string;
  variant?: ButtonVariant;
  size?: keyof typeof SIZES;
  ref?: Ref<HTMLButtonElement> | undefined;
}

export function IconButton({
  icon,
  label,
  variant = 'ghost',
  size = 'default',
  type = 'button',
  className,
  ...props
}: IconButtonProps): ReactNode {
  return (
    <button
      type={type}
      aria-label={label}
      className={cn(BASE, VARIANTS[variant], SIZES[size].button, className)}
      {...props}
    >
      <Icon icon={icon} size={SIZES[size].icon} />
    </button>
  );
}
