import type { ReactNode } from 'react';

import { cn } from './cn.ts';

// A progress bar with the browser's own element: its value is read out, its height is a token, and its width needs no
// style attribute (docs/architecture/security.md keeps inline styles out of the pages).
export type ProgressTone = 'brand' | 'success' | 'warning' | 'error';

const TONES: Record<ProgressTone, string> = {
  brand: '[&::-webkit-progress-value]:bg-surface-brand [&::-moz-progress-bar]:bg-surface-brand',
  success: '[&::-webkit-progress-value]:bg-status-success-solid [&::-moz-progress-bar]:bg-status-success-solid',
  warning: '[&::-webkit-progress-value]:bg-status-warning-solid [&::-moz-progress-bar]:bg-status-warning-solid',
  error: '[&::-webkit-progress-value]:bg-status-error-solid [&::-moz-progress-bar]:bg-status-error-solid',
};

const BAR =
  'h-2 w-full appearance-none overflow-hidden rounded-full border-0 bg-surface-subtle ' +
  '[&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-surface-subtle ' +
  '[&::-webkit-progress-value]:rounded-full [&::-moz-progress-bar]:rounded-full';

export interface ProgressProps {
  /** 0 to 100; anything outside is kept at the ends. */
  value: number;
  /** What the bar is counting, read out with the number. */
  label: string;
  tone?: ProgressTone;
  /** Shows "60%" beside the label. */
  showValue?: boolean;
  className?: string | undefined;
}

export function Progress({ value, label, tone = 'brand', showValue = false, className }: ProgressProps): ReactNode {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(value) ? Math.round(value) : 0));
  return (
    <div className={cn('flex w-full flex-col gap-1', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="ct-caption-default text-text-secondary">{label}</span>
        {showValue ? <span className="ct-caption-medium ct-tabular text-text-primary">{clamped}%</span> : null}
      </div>
      <progress aria-label={label} max={100} value={clamped} className={cn(BAR, TONES[tone])}>
        {clamped}%
      </progress>
    </div>
  );
}
