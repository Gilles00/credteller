import type { ReactNode } from 'react';

import { cn } from './cn.ts';

// Status colours are always a tag, a dot and words, never colour alone (docs/mvp-spec/12-design-foundations.md §3).
export type TagTone = 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'dispute' | 'closed';

const TONES: Record<TagTone, { tag: string; dot: string }> = {
  success: { tag: 'bg-status-success-surface text-status-success-text', dot: 'bg-status-success-solid' },
  warning: { tag: 'bg-status-warning-surface text-status-warning-text', dot: 'bg-status-warning-solid' },
  error: { tag: 'bg-status-error-surface text-status-error-text', dot: 'bg-status-error-solid' },
  info: { tag: 'bg-status-info-surface text-status-info-text', dot: 'bg-status-info-solid' },
  neutral: { tag: 'bg-status-neutral-surface text-status-neutral-text', dot: 'bg-status-neutral-solid' },
  dispute: { tag: 'bg-status-dispute-surface text-status-dispute-text', dot: 'bg-status-dispute-solid' },
  closed: { tag: 'bg-status-closed-surface text-status-closed-text', dot: 'bg-status-closed-solid' },
};

export interface TagProps {
  tone?: TagTone;
  className?: string | undefined;
  children: ReactNode;
}

export function Tag({ tone = 'neutral', className, children }: TagProps): ReactNode {
  return (
    <span
      className={cn(
        'ct-label-small inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-1',
        TONES[tone].tag,
        className,
      )}
    >
      {children}
    </span>
  );
}

// The eight statuses a loan can show (docs/mvp-spec/05-network-rules.md R8, 12-design-foundations.md §3).
export type LoanStatus =
  | 'current'
  | 'overdue_1_29'
  | 'overdue_30_plus'
  | 'status_not_updated'
  | 'reported_repaid_unconfirmed'
  | 'under_dispute'
  | 'repaid'
  | 'written_off';

export const LOAN_STATUS: Readonly<Record<LoanStatus, { tone: TagTone; label: string }>> = {
  current: { tone: 'info', label: 'Current' },
  overdue_1_29: { tone: 'warning', label: 'Overdue 1–29 days' },
  overdue_30_plus: { tone: 'error', label: 'Overdue 30+ days' },
  status_not_updated: { tone: 'neutral', label: 'Status not updated' },
  reported_repaid_unconfirmed: { tone: 'neutral', label: 'Borrower reports repaid' },
  under_dispute: { tone: 'dispute', label: 'Under dispute' },
  repaid: { tone: 'success', label: 'Repaid' },
  written_off: { tone: 'closed', label: 'Written off' },
};

export interface StatusTagProps {
  status: LoanStatus;
  /** Overrides the usual words, when a screen needs its own. */
  label?: string | undefined;
  className?: string | undefined;
}

export function StatusTag({ status, label, className }: StatusTagProps): ReactNode {
  const { tone, label: words } = LOAN_STATUS[status];
  return (
    <Tag tone={tone} className={className}>
      <span aria-hidden className={cn('size-1.5 rounded-full', TONES[tone].dot)} />
      {label ?? words}
    </Tag>
  );
}
