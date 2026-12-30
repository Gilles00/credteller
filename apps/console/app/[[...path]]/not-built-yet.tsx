'use client';

import type { ReactNode } from 'react';

import { List } from '@credteller/ui';

import { ConsoleFrame } from '../console-frame.tsx';
import { PAGES, menusFor, type PageId } from '../pages.ts';

export function NotBuiltYet({ page }: { page: PageId }): ReactNode {
  return (
    <ConsoleFrame page={page}>
      {(me) =>
        page === 'more' ? (
          <List
            label="More"
            items={menusFor(me).more.map((id) => {
              const { href, label, icon } = PAGES[id];
              return { key: id, title: label, icon, href };
            })}
          />
        ) : (
          <p className="ct-body-default text-text-secondary">This page is being built.</p>
        )
      }
    </ConsoleFrame>
  );
}
