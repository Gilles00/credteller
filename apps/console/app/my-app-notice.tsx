'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

import { api, useRead } from '@credteller/account';
import { Banner, Link, buttonClasses } from '@credteller/ui';

import type { Me } from './me.ts';

export const MY_APP = 'my-app';

/**
 * What would lock a main admin out if they lost their phone now: no written-down codes, or nobody else who could help. Not
 * drawn in Figma. When it can't be read, nothing is said here: the page itself says what is wrong.
 */
export function MyAppNotice({ me }: { me: Me }): ReactNode {
  const { data } = useRead([MY_APP], (signal) => api('myApp', { signal }));
  const mine = `/users/${me.id}`;
  const here = usePathname() === mine;
  if (!data) return null;
  const { codes_left: left, codes_seen: seen, main_admins: admins } = data;
  return (
    <>
      {left === 0 || !seen ? (
        <Banner
          tone="warning"
          title={left === 0 ? 'You have no codes for a lost phone' : 'Did you write down your codes for a lost phone?'}
          action={
            here ? null : (
              <Link href={mine} className={buttonClasses('secondary', 'small')}>
                Go to my page
              </Link>
            )
          }
        >
          {left === 0
            ? 'If you lose your phone now, you can’t get in. Make new codes on your page.'
            : 'You didn’t tell us that you have the newest ones, and older ones don’t work. Make new ones on your page, and write them down.'}
        </Banner>
      ) : null}
      {admins === 1 ? (
        <Banner tone="warning" title="You are the only main admin">
          If you lose your phone and your codes, nobody here can let you in. Give someone else the role Main admin too.
        </Banner>
      ) : null}
    </>
  );
}
