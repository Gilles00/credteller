import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { Card, List } from '@credteller/ui';

import { ApiProof } from '../api-proof.tsx';
import { LenderFrame } from '../lender-frame.tsx';
import { whoIsIt } from '../me.ts';
import { PAGES, canOpen, firstPage, menusFor, pageAt, type PageId } from '../pages.ts';

// Stands in for every page that isn't built yet, so that each menu item leads somewhere. A page that gets a folder of its
// own takes the place of this one, milestone by milestone.
export default async function Page({ params }: Readonly<{ params: Promise<{ path?: string[] }> }>): Promise<ReactNode> {
  const { path = [] } = await params;
  const page = pageAt(`/${path.join('/')}`);
  if (!page) notFound();
  const me = await whoIsIt();
  if (page === 'home' && !canOpen(me, page)) redirect(firstPage(me).href);
  // On a desktop, Network updates is reached from Settings.
  const inSettings: PageId[] = page === 'settings' && canOpen(me, 'networkUpdates') ? ['networkUpdates'] : [];
  const work = page === 'more' ? menusFor(me).more : inSettings;
  return (
    <LenderFrame me={me} page={page}>
      {page === 'more' ? (
        <Card>
          <p className="ct-body-large-medium">{me.business}</p>
          <p className="ct-caption-default text-text-secondary">
            {me.branches[0]} branch · {me.name}
          </p>
        </Card>
      ) : null}
      {work.length > 0 ? (
        <>
          <h2 className="ct-heading-h4">Your work</h2>
          <List
            items={work.map((id) => ({ key: id, title: PAGES[id].label, icon: PAGES[id].icon, href: PAGES[id].href }))}
          />
        </>
      ) : null}
      <ApiProof />
      <p className="ct-body-default text-text-secondary">This page is being built.</p>
    </LenderFrame>
  );
}
