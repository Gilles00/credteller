import type { ReactNode } from 'react';

import { onlySignedIn, type Search } from '@credteller/account/signed-in';

import { AuditLogPage } from './audit-log.tsx';

export default async function Page({ searchParams }: Readonly<{ searchParams: Promise<Search> }>): Promise<ReactNode> {
  await onlySignedIn('/audit-log', await searchParams);
  return <AuditLogPage />;
}
