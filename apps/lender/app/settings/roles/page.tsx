import type { ReactNode } from 'react';

import { onlySignedIn, type Search } from '@credteller/account/signed-in';

import { RolesPage } from './roles.tsx';

export default async function Page({ searchParams }: Readonly<{ searchParams: Promise<Search> }>): Promise<ReactNode> {
  await onlySignedIn('/settings/roles', await searchParams);
  return <RolesPage />;
}
