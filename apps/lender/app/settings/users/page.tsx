import type { ReactNode } from 'react';

import { onlySignedIn, type Search } from '@credteller/account/signed-in';

import { UsersPage } from './users.tsx';

export default async function Page({ searchParams }: Readonly<{ searchParams: Promise<Search> }>): Promise<ReactNode> {
  await onlySignedIn('/settings/users', await searchParams);
  return <UsersPage />;
}
