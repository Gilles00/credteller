import type { ReactNode } from 'react';

import { onlySignedIn, type Search } from '@credteller/account/signed-in';

import { RolePage } from '../[id]/role.tsx';

export default async function Page({ searchParams }: Readonly<{ searchParams: Promise<Search> }>): Promise<ReactNode> {
  await onlySignedIn('/settings/roles/new', await searchParams);
  return <RolePage />;
}
