import type { ReactNode } from 'react';

import { ownAddress } from '@credteller/core/own-address';

import { ForgotPassword } from './forgot-password.tsx';

interface Props {
  searchParams: Promise<{ back?: string | string[] }>;
}

export default async function Page({ searchParams }: Props): Promise<ReactNode> {
  const { back } = await searchParams;
  return <ForgotPassword to={ownAddress(typeof back === 'string' ? back : undefined)} />;
}
