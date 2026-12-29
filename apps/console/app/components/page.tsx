import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { Gallery } from './gallery.tsx';

// Every component of packages/ui beside its neighbours, to compare with Figma and to test in a browser. It is there with
// `pnpm dev`, and in a build only when the server is started with SHOW_COMPONENTS=yes, which no deployment does.
export default async function Page({
  searchParams,
}: Readonly<{ searchParams: Promise<{ show?: string | string[] }> }>): Promise<ReactNode> {
  if (process.env.NODE_ENV !== 'development' && process.env.SHOW_COMPONENTS !== 'yes') notFound();
  const { show } = await searchParams;
  return <Gallery show={typeof show === 'string' ? show : 'all'} />;
}
