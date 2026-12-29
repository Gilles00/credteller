import { cn } from './cn.ts';

// Apart from button.tsx, which is for the browser: a page made on the server gives a link the look of a button with this.

// Figma: pill buttons, 48 px tall, 24 px side padding, Label/Large (docs/mvp-spec/12-design-foundations.md §5).
// The smaller size keeps the 44 px touch target and uses Label/Default for dense rows and tables.
// Amber is for actions only, and its label is dark: white on amber fails contrast (§3).
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'default' | 'small';

const BASE =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full transition-colors ' +
  'disabled:cursor-not-allowed disabled:border-border-default disabled:bg-surface-disabled disabled:text-text-disabled ' +
  'aria-disabled:cursor-not-allowed aria-disabled:border-border-default aria-disabled:bg-surface-disabled aria-disabled:text-text-disabled';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-surface-brand text-text-on-brand hover:bg-surface-brand-hover active:bg-surface-brand-hover',
  secondary: 'border border-border-strong bg-surface-card text-text-primary hover:bg-surface-subtle',
  ghost: 'text-text-primary hover:bg-surface-subtle',
  danger: 'border border-status-error-solid bg-surface-card text-status-error-text hover:bg-status-error-surface',
};

const SIZES: Record<ButtonSize, string> = {
  default: 'min-h-12 px-6 ct-label-large',
  small: 'min-h-11 px-4 ct-label-default',
};

/** The look of a button for something that isn't one: a link that goes to another page. */
export function buttonClasses(variant: ButtonVariant = 'primary', size: ButtonSize = 'default'): string {
  return cn(BASE, VARIANTS[variant], SIZES[size]);
}
