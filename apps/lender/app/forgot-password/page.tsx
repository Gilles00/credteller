import type { ReactNode } from 'react';

import { ownAddress } from '@credteller/core/own-address';

import { ForgotPassword } from './forgot-password.tsx';

export default async function Page({ searchParams }: PageProps<'/forgot-password'>): Promise<ReactNode> {
  const { back } = await searchParams;
  return <ForgotPassword to={ownAddress(typeof back === 'string' ? back : undefined)} />;
}
