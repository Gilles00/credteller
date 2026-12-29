import type { ReactNode } from 'react';

import { cn } from './cn.ts';

// Figma KPI Card: a quiet label, the number in Numeric/KPI with equal-width figures, and one line of note. It is white
// with a border on a phone too.
export interface KpiCardProps {
  label: string;
  /** Whole shillings, or a count. The caller formats it; nothing is rounded here. */
  value: string | number;
  note?: string | undefined;
  className?: string | undefined;
}

export function KpiCard({ label, value, note, className }: KpiCardProps): ReactNode {
  return (
    <div className={cn('flex flex-col gap-1 rounded-lg border border-border-default bg-surface-card p-5', className)}>
      <span className="ct-caption-medium text-text-muted">{label}</span>
      <span className="ct-numeric-kpi text-text-primary">{value}</span>
      {note ? <span className="ct-caption-default text-text-secondary">{note}</span> : null}
    </div>
  );
}
