import { api, useWhoIsIt, type Read } from '@credteller/account';
import type { LenderAccess, Me as SignedIn } from '@credteller/api-client';
import type { Access } from '@credteller/core/access';

/**
 * The features of a lender's roles (docs/mvp-spec/02-users-and-roles.md), as the contract names them. And `users`, which no
 * role can have: only the owner manages them.
 */
export type Feature = keyof LenderAccess | 'users';

/** The API has no plans yet. M2.3, which brings them, adds this to its answer. */
export interface Plan {
  plan: 'loan-management' | 'network-only';
  /** How a lender on Network only keeps the network up to date. */
  updates: 'typed' | 'file';
}

export type Me = Omit<SignedIn, 'access'> & Plan & { access: Access<Feature> };

const EVERYONE_FOR_NOW: Plan = { plan: 'loan-management', updates: 'typed' };

const withUsers = (me: SignedIn): Me => ({
  ...EVERYONE_FOR_NOW,
  ...me,
  access: { ...me.access, users: me.is_owner ? 'change' : 'no' },
});

/** Who is signed in, and what they may do. */
export function useMe(): Omit<Read<SignedIn>, 'data'> & { me: Me | undefined } {
  const { data, error, refetch } = useWhoIsIt((signal) => api('me', { signal }));
  return { me: data && withUsers(data), error, refetch };
}
