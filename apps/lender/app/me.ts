import type { UseQueryResult } from '@tanstack/react-query';

import type { LenderAccess, Me as SignedIn } from '@credteller/api-client';

import { api } from './api.ts';
import { useRead, type Refused } from './data.tsx';

/** The features of a lender's roles (docs/mvp-spec/02-users-and-roles.md), as the contract names them. */
export type Feature = keyof LenderAccess;

/** The API has no plans yet. M2.3, which brings them, adds this to its answer. */
export interface Plan {
  plan: 'loan-management' | 'network-only';
  /** How a lender on Network only keeps the network up to date. */
  updates: 'typed' | 'file';
}

export type Me = SignedIn & Plan;

const EVERYONE_FOR_NOW: Plan = { plan: 'loan-management', updates: 'typed' };

/** Who is signed in. Read anew on each page, so that a change of a role works on the next tap. */
export function useMe(): Pick<UseQueryResult<SignedIn, Refused>, 'error' | 'refetch'> & { me: Me | undefined } {
  const { data, error, refetch } = useRead(['me'], (signal) => api('me', { signal }));
  return { me: data && { ...data, ...EVERYONE_FOR_NOW }, error, refetch };
}
