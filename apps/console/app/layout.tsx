import type { Metadata } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';

import { AlwaysAnew, DataProvider } from '@credteller/account';
import { MessageProvider } from '@credteller/ui';

import './globals.css';
import { StaffSignOut } from './staff-sign-out.tsx';

export const metadata: Metadata = {
  title: 'CredTeller staff',
  // Taken off when the app opens to everyone (M14).
  robots: { index: false, follow: false },
  icons: { icon: 'data:,' },
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>): Promise<ReactNode> {
  // Each page is made for its own request, so that it carries that request's nonce (proxy.ts).
  await connection();
  return (
    <html lang="en">
      <body>
        <AlwaysAnew />
        <DataProvider>
          <StaffSignOut>
            <MessageProvider>{children}</MessageProvider>
          </StaffSignOut>
        </DataProvider>
      </body>
    </html>
  );
}
