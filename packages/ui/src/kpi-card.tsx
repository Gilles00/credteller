import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from './cn.ts';
import { Icon } from './icon.tsx';

// Figma KPI Card: a quiet label, the number in Numeric/KPI with equal-width figures, and one line of note.
export interface KpiCardProps {
  label: string;
  /** Whole shillings, or a count. The caller formats it; nothing is rounded here. */
  value: string | number;
  note?: string | undefined;
  icon?: LucideIcon | undefined;
  className?: string | undefined;
}

export function KpiCard({ label, value, note, icon, className }: KpiCardProps): ReactNode {
  return (
    <div
      className={cn(
        'flex flex-col gap-1 rounded-lg bg-surface-subtle p-4',
        'md:border md:border-border-default md:bg-surface-card md:p-5',
        className,
      )}
    >
      <div className="flex items-center gap-2 text-text-secondary">
        {icon ? <Icon icon={icon} size={20} className="shrink-0 text-icon-muted" /> : null}
        <span className="ct-body-default-medium">{label}</span>
      </div>
      <span className="ct-numeric-kpi text-text-primary">{value}</span>
      {note ? <span className="ct-caption-default text-text-muted">{note}</span> : null}
    </div>
  );
}
