import NextLink from 'next/link';
import type { ComponentProps, ReactNode } from 'react';

// Goes to another page of the same app without loading the app again. Nothing is fetched before the tap: a menu of eleven
// pages would spend a lender's data on pages that nobody opens.
export type LinkProps = Omit<ComponentProps<typeof NextLink>, 'prefetch'>;

export function Link(props: LinkProps): ReactNode {
  return <NextLink {...props} prefetch={false} />;
}
