import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { onlySignedIn, type Search } from '@credteller/account/signed-in';

import { pageAt } from '../pages.ts';
import { NotBuiltYet } from './not-built-yet.tsx';

interface Props {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Search>;
}

// Stands in for every page that isn't built yet, so that each menu item leads somewhere. A page that gets a folder of its
// own takes the place of this one, milestone by milestone.
export default async function Page({ params, searchParams }: Readonly<Props>): Promise<ReactNode> {
  const { path = [] } = await params;
  const address = `/${path.join('/')}`;
  const page = pageAt(address);
  if (!page) notFound();
  await onlySignedIn(address, await searchParams);
  return <NotBuiltYet page={page} />;
}
