'use client';

import type { ReactNode } from 'react';

import { SignOutProvider, api } from '@credteller/account';

const ask = () => api('staffSignOut');

/** Signing out of the console, for all of its pages. */
export const StaffSignOut = ({ children }: { children: ReactNode }): ReactNode => (
  <SignOutProvider ask={ask}>{children}</SignOutProvider>
);
