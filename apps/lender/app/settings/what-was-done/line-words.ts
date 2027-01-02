// The words for each kind of line in the record of a lender. A new kind in the contract doesn't compile without them.
import type { LenderAction, LineValues, WhatWasDone } from '@credteller/api-client';
import { change, levels, renamed, textIn } from '@credteller/core/lines';

import type { Me } from '../../me.ts';
import { PAGES } from '../../pages.ts';
import { ROLES } from '../users-and-roles.tsx';
import { FEATURES, everyBranchInside, levelOf } from '../users/user-words.ts';

export type Line = WhatWasDone['lines'][number];
const WHAT: Readonly<Record<LenderAction, string>> = {
  user_invited: 'Added a user',
  user_invited_again: 'Sent an invitation again',
  user_invitation_cancelled: 'Cancelled an invitation',
  user_joined: 'Joined',
  user_new_password: 'Chose a new password',
  user_changed: 'Changed a user',
  user_turned_off: "Turned off a user's access",
  user_turned_on: "Turned on a user's access",
  user_phone_signed_out: 'Signed out a phone',
  role_made: 'Made a role',
  role_changed: 'Changed a role',
  role_taken_away: 'Took a role away',
};
// Someone did these themselves, so the name isn't said twice.
const OWN: readonly string[] = ['user_joined', 'user_new_password'] satisfies LenderAction[];

/** Always words, also for a kind that this app doesn't know yet. */
export const whatOf = (action: string): string =>
  Object.hasOwn(WHAT, action) ? WHAT[action as LenderAction] : 'Changed something';

/** Whom or what it was about, when that isn't who did it. */
export const aboutOf = ({ action, about }: Line): string | undefined =>
  OWN.includes(action) ? undefined : (about.name ?? undefined);

/** The page of the user or the role. */
export function pageOf({ action, about }: Line): string | undefined {
  if (about.opens === null) return undefined;
  return `${action.startsWith('role_') ? ROLES : PAGES.users.href}/${about.opens}`;
}

/** "Mbarara, Ishaka", "both branches", or how many when there were too many to name. */
function branchesIn({ branches, branch_count: count }: LineValues, me: Me): string | undefined {
  if (branches === 'all') return everyBranchInside(me);
  if (Array.isArray(branches)) return branches.join(', ');
  return typeof count === 'number' ? `${String(count)} branches` : undefined;
}

/** What stands after the name: what changed, and why. */
export function detailsOf({ action, old, new: now, reason }: Line, me: Me): string[] {
  return [
    ...renamed(old, now),
    ...change('role', textIn(old, 'role'), textIn(now, 'role')),
    ...change('branch', branchesIn(old, me), branchesIn(now, me)),
    ...change('email', textIn(old, 'email'), textIn(now, 'email')),
    ...(action === 'role_changed' ? levels(FEATURES, old, now, (level, feature) => levelOf(feature, level).label) : []),
    ...(action === 'user_phone_signed_out' ? [textIn(old, 'device') ?? 'a phone or computer'] : []),
    ...(reason === null ? [] : [reason]),
  ];
}
