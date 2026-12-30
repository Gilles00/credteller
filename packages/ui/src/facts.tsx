import type { ReactNode } from 'react';

import { cn } from './cn.ts';

export interface Fact {
  label: string;
  value: ReactNode;
  /** Left out on the other one. */
  onlyOn?: 'phone' | 'desktop' | undefined;
}

/**
 * A grey card with what is known: a quiet word at the left, and the answer at the right (Figma, Users and roles 3a and 4).
 * `bare`: without the card, for inside another one (6).
 */
export function Facts({ facts, bare }: { facts: readonly Fact[]; bare?: boolean | undefined }): ReactNode {
  return (
    <dl className={cn('flex flex-col gap-3', !bare && 'rounded-lg bg-surface-subtle p-4')}>
      {facts.map(({ label, value, onlyOn }) => (
        <div
          key={label + (onlyOn ?? '')}
          className={cn(
            'flex items-center justify-between gap-3',
            onlyOn === 'phone' && 'lg:hidden',
            onlyOn === 'desktop' && 'max-lg:hidden',
          )}
        >
          <dt className="ct-body-default shrink-0 text-text-secondary">{label}</dt>
          <dd className="ct-body-default-medium min-w-0 text-right wrap-anywhere text-text-primary">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
