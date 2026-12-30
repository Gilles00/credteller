import type { LenderAccess, Me as SignedIn } from '@credteller/api-client';

import { api } from './api.ts';
import { useRead, type Read } from './data.tsx';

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

// Whom the app was loaded for, in this tab. It outlives what was read, so that a refusal in between hides nobody.
let loadedFor: string | undefined;

/** Who is signed in. Read anew on each page, so that a change of a role works on the next tap. */
export function useMe(): Omit<Read<SignedIn>, 'data'> & { me: Me | undefined } {
  const { data, error, refetch } = useRead(['me'], async (signal) => {
    const answer = await api('me', { signal });
    if (!answer.ok) return answer;
    loadedFor ??= answer.data.id;
    if (loadedFor !== answer.data.id) {
      // Someone else signed in with this browser, in another tab. Nothing of who was here may stay in memory.
      window.location.reload();
      return new Promise<never>(() => undefined);
    }
    return answer;
  });
  return { me: data && { ...EVERYONE_FOR_NOW, ...data }, error, refetch };
}
