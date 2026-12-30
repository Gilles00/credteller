import type { ReactNode } from 'react';

import { ownAddress } from '@credteller/core/own-address';

import { SignIn } from './sign-in.tsx';

export default async function Page({ searchParams }: PageProps<'/sign-in'>): Promise<ReactNode> {
  const { back } = await searchParams;
  return <SignIn to={ownAddress(typeof back === 'string' ? back : undefined)} />;
}
