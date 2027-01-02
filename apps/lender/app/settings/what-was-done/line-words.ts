// The words for each kind of line in the record of a lender. A new kind in the contract doesn't compile without them.
import type { LenderAccess, LenderAction, LineValues, WhatWasDone } from '@credteller/api-client';

import type { Me } from '../../me.ts';
import { PAGES } from '../../pages.ts';
import { ROLES } from '../users-and-roles.tsx';
import { FEATURES, everyBranchInside, levelOf } from '../users/user-words.ts';

export type Line = WhatWasDone['lines'][number];
type Value = LineValues[string] | undefined;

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

const text = (value: Value): string | undefined => (typeof value === 'string' ? value : undefined);

/** "Mbarara, Ishaka", "both branches", or how many when there were too many to name. */
function branchesIn({ branches, branch_count: count }: LineValues, me: Me): string | undefined {
  if (branches === 'all') return everyBranchInside(me);
  if (Array.isArray(branches)) return branches.join(', ');
  return typeof count === 'number' ? `${String(count)} branches` : undefined;
}

/** "role Cashier → Accountant", or only what it became. */
function change(name: string, before: string | undefined, after: string | undefined): string[] {
  if (before === after || after === undefined) return [];
  return [before === undefined ? after : `${name} ${before} → ${after}`];
}

const isLevel = (value: Value): value is LenderAccess[keyof LenderAccess] =>
  value === 'no' || value === 'see' || value === 'change';

/** "Reports: no access → can see" */
const levels = (old: LineValues, now: LineValues): string[] =>
  FEATURES.flatMap(({ feature, name }) => {
    const [before, after] = [old[feature], now[feature]];
    if (!isLevel(before) || !isLevel(after) || before === after) return [];
    const [was, is] = [before, after].map((level) => levelOf(feature, level).label.toLowerCase());
    return [`${name}: ${was ?? ''} → ${is ?? ''}`];
  });

/** What stands after the name: what changed, and why. */
export function detailsOf({ action, old, new: now, reason }: Line, me: Me): string[] {
  const renamed = text(old.name) !== undefined && text(now.name) !== undefined && old.name !== now.name;
  const device =
    action === 'user_phone_signed_out' ? [text(old.device) ?? text(now.device) ?? 'a phone or computer'] : [];
  return [
    ...(renamed ? [`now called ${text(now.name) ?? ''}`] : []),
    ...change('role', text(old.role), text(now.role)),
    ...change('branch', branchesIn(old, me), branchesIn(now, me)),
    ...change('email', text(old.email), text(now.email)),
    ...(action === 'role_changed' ? levels(old, now) : []),
    ...device,
    ...(reason === null ? [] : [reason]),
  ];
}
