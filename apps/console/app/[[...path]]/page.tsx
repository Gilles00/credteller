import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { List } from '@credteller/ui';

import { ApiProof } from '../api-proof.tsx';
import { ConsoleFrame } from '../console-frame.tsx';
import { whoIsIt } from '../me.ts';
import { canOpen, menusFor, pageAt } from '../pages.ts';

// Stands in for every page that isn't built yet, so that each menu item leads somewhere. A page that gets a folder of its
// own takes the place of this one, milestone by milestone.
export default async function Page({ params }: Readonly<{ params: Promise<{ path?: string[] }> }>): Promise<ReactNode> {
  const { path = [] } = await params;
  const page = pageAt(`/${path.join('/')}`);
  if (!page) notFound();
  const me = await whoIsIt();
  const { first, more } = menusFor(me);
  if (page.href === '/' && !canOpen(me, page)) redirect(first.href);
  return (
    <ConsoleFrame me={me} page={page}>
      {page.href === '/more' ? (
        <List label="More" items={more.map(({ href, label, icon }) => ({ key: href, title: label, icon, href }))} />
      ) : (
        <>
          <ApiProof />
          <p className="ct-body-default text-text-secondary">This page is being built.</p>
        </>
      )}
    </ConsoleFrame>
  );
}
