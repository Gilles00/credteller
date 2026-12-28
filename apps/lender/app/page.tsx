import type { ReactNode } from 'react';

// Only proves that the app, the theme and the headers work. The Figma screens replace it, milestone by milestone.
export default function Page(): ReactNode {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 p-6 text-center">
      <h1 className="ct-heading-h1">CredTeller for lenders</h1>
      <p className="ct-body-large text-text-secondary">This app is being built.</p>
    </main>
  );
}
