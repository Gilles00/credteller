import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from './cn.ts';

// The same card on both screens: soft grey without a border on a phone, a white card on the grey page on a desktop
// (docs/mvp-spec/12-design-foundations.md §5).
export interface CardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: ReactNode;
  children: ReactNode;
}

export function Card({ title, children, className, ...props }: CardProps): ReactNode {
  return (
    <div
      className={cn(
        'rounded-lg bg-surface-subtle p-4',
        'lg:border lg:border-border-default lg:bg-surface-card lg:p-6',
        className,
      )}
      {...props}
    >
      {title ? <h3 className="ct-heading-h4 mb-4 text-text-primary">{title}</h3> : null}
      {children}
    </div>
  );
}
