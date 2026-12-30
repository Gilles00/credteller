import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { onlySignedIn, type Search } from '@credteller/account/signed-in';

import { RolePage } from './role.tsx';

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export default async function Page({
  params,
  searchParams,
}: Readonly<{ params: Promise<{ id: string }>; searchParams: Promise<Search> }>): Promise<ReactNode> {
  const { id } = await params;
  if (!ID.test(id)) notFound();
  await onlySignedIn(`/settings/roles/${id}`, await searchParams);
  return <RolePage id={id} />;
}
