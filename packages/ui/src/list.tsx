import { ChevronRight, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from './cn.ts';
import { Icon } from './icon.tsx';
import { Link } from './link.tsx';

// Figma's list on a phone (Loans, Borrowers, More, the first day): a title, one quiet line, and a tag or an arrow at the
// end, with a thin line between two rows. A row with an address is a link over its whole height.
export interface ListItem {
  title: string;
  detail?: string | undefined;
  icon?: LucideIcon | undefined;
  /** What stands at the end, such as a status tag. A link without it gets an arrow. */
  end?: ReactNode;
  href?: string | undefined;
  /** A link with something at the end keeps its arrow too (Figma, Users and roles 9). */
  arrow?: boolean | undefined;
  /** Opens something on the same page. Such a row keeps its arrow also with something at the end. */
  onSelect?: (() => void) | undefined;
}

export interface ListProps {
  /** Names the list for a screen reader: "Loans". */
  label?: string | undefined;
  items: readonly (ListItem & { key: string })[];
  className?: string | undefined;
}

const ROW = 'flex items-center gap-3 py-3';

export function List({ label, items, className }: ListProps): ReactNode {
  return (
    <ul aria-label={label} className={cn('flex flex-col', className)}>
      {items.map(({ key, title, detail, icon, end, href, arrow, onSelect }) => {
        const inside = (
          <>
            {icon ? <Icon icon={icon} className="shrink-0 text-icon-default" /> : null}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="ct-body-large-medium text-text-primary">{title}</span>
              {detail ? <span className="ct-caption-default text-text-secondary">{detail}</span> : null}
            </span>
            {end}
            {onSelect || (href && (arrow || end === undefined)) ? (
              <Icon icon={ChevronRight} size={20} className="shrink-0 text-icon-default" />
            ) : null}
          </>
        );
        return (
          <li key={key} className="border-b border-border-default last:border-0">
            {href ? (
              <Link href={href} className={cn(ROW, 'rounded-sm')}>
                {inside}
              </Link>
            ) : onSelect ? (
              <button type="button" onClick={onSelect} className={cn(ROW, 'w-full rounded-sm text-left')}>
                {inside}
              </button>
            ) : (
              <div className={ROW}>{inside}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
