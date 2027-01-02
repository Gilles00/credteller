import { api, useWhoIsIt, type Read } from '@credteller/account';
import type { LenderAccess, Me as SignedIn } from '@credteller/api-client';
import type { Access } from '@credteller/core/access';

/**
 * The features of a lender's roles (docs/mvp-spec/02-users-and-roles.md), as the contract names them. And two that no role has
 * by name: `users`, which only the owner manages, and `record`, which the owner and who approves loans can read.
 */
export type Feature = keyof LenderAccess | 'users' | 'record';

/** The API has no plans yet. M2.3, which brings them, adds this to its answer. */
export interface Plan {
  plan: 'loan-management' | 'network-only';
  /** How a lender on Network only keeps the network up to date. */
  updates: 'typed' | 'file';
}

export type Me = Omit<SignedIn, 'access'> & Plan & { access: Access<Feature> };

const EVERYONE_FOR_NOW: Plan = { plan: 'loan-management', updates: 'typed' };

const withTheOwners = (me: SignedIn): Me => ({
  ...EVERYONE_FOR_NOW,
  ...me,
  access: {
    ...me.access,
    users: me.is_owner ? 'change' : 'no',
    record: me.is_owner || me.access.approve === 'change' ? 'see' : 'no',
  },
});

/** Who is signed in, and what they may do. */
export function useMe(): Omit<Read<SignedIn>, 'data'> & { me: Me | undefined } {
  const { data, error, refetch } = useWhoIsIt((signal) => api('me', { signal }));
  return { me: data && withTheOwners(data), error, refetch };
}
