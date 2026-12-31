import type { ReactNode } from 'react';

import { TabLinks } from '@credteller/ui';

import { PAGES } from '../pages.ts';

export const ROLES = '/users/roles';

/** The two tabs of Figma, Admin 34. */
export function UsersAndRoles({ current }: { current: 'users' | 'roles' }): ReactNode {
  return (
    <TabLinks
      label="Users and roles"
      links={[
        { href: PAGES.users.href, label: 'Users' },
        { href: ROLES, label: 'Roles' },
      ]}
      current={current === 'users' ? PAGES.users.href : ROLES}
    />
  );
}
