'use client';

import type { ReactNode } from 'react';

import { Card, List } from '@credteller/ui';

import { LenderFrame } from '../lender-frame.tsx';
import type { Me } from '../me.ts';
import { PAGES, canOpen, menusFor, type PageId } from '../pages.ts';

/** Under the heading "Your work". On a desktop, these are reached from Settings. */
function workOn(page: PageId, me: Me): readonly PageId[] {
  if (page === 'more') return menusFor(me).more;
  return page === 'settings'
    ? (['users', 'networkUpdates', 'whatWasDone'] as const).filter((id) => canOpen(me, id))
    : [];
}

export function NotBuiltYet({ page }: { page: PageId }): ReactNode {
  return (
    <LenderFrame page={page}>
      {(me) => {
        const work = workOn(page, me);
        const [branch] = me.branches;
        return (
          <>
            {page === 'more' ? (
              <Card>
                <p className="ct-body-large-medium">{me.business}</p>
                <p className="ct-caption-default text-text-secondary">
                  {branch ? `${branch.name} branch · ${me.name}` : me.name}
                </p>
              </Card>
            ) : null}
            {work.length > 0 ? (
              <>
                <h2 className="ct-heading-h4">Your work</h2>
                <List
                  items={work.map((id) => ({
                    key: id,
                    title: PAGES[id].label,
                    icon: PAGES[id].icon,
                    href: PAGES[id].href,
                  }))}
                />
              </>
            ) : null}
            <p className="ct-body-default text-text-secondary">This page is being built.</p>
          </>
        );
      }}
    </LenderFrame>
  );
}
