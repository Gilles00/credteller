import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Icon } from './icon.tsx';

/** One small, quiet line with a symbol under a form: who needs a password, how long a code works. */
export function Note({ icon, children }: { icon: LucideIcon; children: ReactNode }): ReactNode {
  return (
    <p className="ct-caption-default flex items-start gap-2 text-text-muted">
      <Icon icon={icon} size={16} className="shrink-0 text-icon-muted" />
      <span className="min-w-0 flex-1">{children}</span>
    </p>
  );
}
