import { api, useWhoIsIt, type Read } from '@credteller/account';
import type { StaffAccess, StaffMe } from '@credteller/api-client';
import type { Access } from '@credteller/core/access';

/**
 * The features of CredTeller's own roles (docs/mvp-spec/02-users-and-roles.md), as the contract names them. And two that no
 * role has a level for: `users` is for a main admin only, and `sales` is the right to work as a sales rep.
 */
export type Feature = keyof StaffAccess | 'users' | 'sales';

export interface Me extends Omit<StaffMe, 'access'> {
  access: Access<Feature>;
}

const withBoth = (signedIn: StaffMe): Me => ({
  ...signedIn,
  access: {
    ...signedIn.access,
    users: signedIn.is_main_admin ? 'change' : 'no',
    sales: signedIn.rights.includes('work_as_sales_rep') ? 'change' : 'no',
  },
});

/** Who is signed in, and what they may do. */
export function useMe(): Omit<Read<StaffMe>, 'data'> & { me: Me | undefined } {
  const { data, error, refetch } = useWhoIsIt((signal) => api('staffMe', { signal }));
  return { me: data && withBoth(data), error, refetch };
}
