import { CircleAlert, CircleCheck, Info, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from './cn.ts';
import { Icon } from './icon.tsx';

// Figma Banner: Info, Success, Warning, Error (docs/mvp-spec/13-screen-designs.md). The symbol and the title carry the
// tone, so it never rests on colour alone. An error is announced as soon as it appears.
export type BannerTone = 'info' | 'success' | 'warning' | 'error';

const TONES: Record<BannerTone, { surface: string; text: string; icon: LucideIcon }> = {
  info: { surface: 'bg-status-info-surface', text: 'text-status-info-text', icon: Info },
  success: { surface: 'bg-status-success-surface', text: 'text-status-success-text', icon: CircleCheck },
  warning: { surface: 'bg-status-warning-surface', text: 'text-status-warning-text', icon: CircleAlert },
  error: { surface: 'bg-status-error-surface', text: 'text-status-error-text', icon: CircleAlert },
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
  const { surface, text, icon } = TONES[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={cn('flex items-start gap-3 rounded-md px-4 py-3', surface, className)}
    >
      <Icon icon={icon} size={20} className={cn('shrink-0', text)} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {title ? <p className={cn('ct-label-default', text)}>{title}</p> : null}
        {children ? <div className="ct-body-default text-text-secondary">{children}</div> : null}
        {action ? <div className="mt-2 flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  );
}
