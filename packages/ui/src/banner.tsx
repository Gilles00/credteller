import { CircleAlert, CircleCheck, Info, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from './cn.ts';
import { Icon } from './icon.tsx';

// Figma Banner: Info, Success, Warning, Error (docs/mvp-spec/13-screen-designs.md). It sits on its tinted surface
// with one symbol, so the tone never rests on colour alone. An error is announced as soon as it appears.
export type BannerTone = 'info' | 'success' | 'warning' | 'error';

const TONES: Record<BannerTone, { surface: string; icon: LucideIcon }> = {
  info: { surface: 'bg-status-info-surface text-status-info-text', icon: Info },
  success: { surface: 'bg-status-success-surface text-status-success-text', icon: CircleCheck },
  warning: { surface: 'bg-status-warning-surface text-status-warning-text', icon: CircleAlert },
  error: { surface: 'bg-status-error-surface text-status-error-text', icon: CircleAlert },
};

export interface BannerProps {
  tone?: BannerTone;
  title?: string | undefined;
  children?: ReactNode;
  /** One button, such as "Try again". */
  action?: ReactNode;
  className?: string | undefined;
}

export function Banner({ tone = 'info', title, children, action, className }: BannerProps): ReactNode {
  const { surface, icon } = TONES[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={cn('flex items-start gap-3 rounded-md p-4', surface, className)}
    >
      <Icon icon={icon} size={20} className="mt-0.5 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title ? <p className="ct-body-default-semibold">{title}</p> : null}
        {children ? <div className="ct-body-default">{children}</div> : null}
        {action ? <div className="mt-2 flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  );
}
