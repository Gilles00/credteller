import type { ReactNode } from 'react';

import { onlySignedIn, type Search } from '@credteller/account/signed-in';

import { WhatWasDonePage } from './what-was-done.tsx';

export default async function Page({ searchParams }: Readonly<{ searchParams: Promise<Search> }>): Promise<ReactNode> {
  await onlySignedIn('/settings/what-was-done', await searchParams);
  return <WhatWasDonePage />;
}
