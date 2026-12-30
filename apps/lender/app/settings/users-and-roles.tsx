import type { ReactNode } from 'react';

import { TabLinks } from '@credteller/ui';

import { PAGES } from '../pages.ts';

export const ROLES = '/settings/roles';

/** The two tabs of Figma, Users and roles 1 and 9. */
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
