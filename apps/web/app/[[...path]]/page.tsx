import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { ApiProof } from '../api-proof.tsx';
import { PAGES } from '../pages.ts';
import { SiteFrame } from '../site-frame.tsx';

// Stands in for every page that isn't built yet, so that each link leads somewhere. A page that gets a folder of its own
// takes the place of this one, milestone by milestone.
export default async function Page({ params }: Readonly<{ params: Promise<{ path?: string[] }> }>): Promise<ReactNode> {
  const { path = [] } = await params;
  const page = PAGES.find(({ href }) => href === `/${path.join('/')}`);
  if (!page) notFound();
  return (
    <SiteFrame current={page.href}>
      <h1 className="ct-heading-h1">{page.label}</h1>
      <ApiProof />
      <p className="ct-body-large text-text-secondary">This page is being built.</p>
    </SiteFrame>
  );
}
