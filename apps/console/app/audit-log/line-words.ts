// The words for each kind of line in the audit log. A new kind in the contract doesn't compile without them.
import type { LineValues, StaffAction, StaffAuditLog, StaffRight } from '@credteller/api-client';
import { change, levels, renamed, textIn } from '@credteller/core/lines';

import { PAGES } from '../pages.ts';
import { FEATURES, RIGHTS, levelOf } from '../users/staff-words.ts';
import { ROLES } from '../users/tabs.tsx';

export type Line = StaffAuditLog['lines'][number];

const WHAT: Readonly<Record<StaffAction, string>> = {
  staff_joined: 'Joined',
  staff_new_password: 'Chose a new password',
  staff_new_app: 'Set up an authenticator app',
  staff_other_phone: 'Moved the app to another phone',
  staff_new_codes: 'Made new codes for a lost phone',
  staff_app_taken_away: 'Took an authenticator app away',
  staff_may_choose_password: 'Was allowed to choose a new password',
  staff_invited: 'Added a user',
  staff_invited_again: 'Sent an invitation again',
  staff_invitation_cancelled: 'Cancelled an invitation',
  staff_role_changed: "Changed a user's role",
  staff_role_made: 'Made a role',
  staff_role_edited: 'Changed a role',
  staff_role_taken_away: 'Took a role away',
  staff_turned_off: "Turned off a user's access",
  staff_turned_on: "Turned on a user's access",
};
// These are always about who did them, so the name isn't said twice.
const OWN: readonly string[] = [
  'staff_joined',
  'staff_new_password',
  'staff_new_app',
  'staff_other_phone',
  'staff_new_codes',
  'staff_may_choose_password',
] satisfies StaffAction[];
const ABOUT_A_ROLE: readonly string[] = [
  'staff_role_made',
  'staff_role_edited',
  'staff_role_taken_away',
] satisfies StaffAction[];

/** Always words, also for a kind that this app doesn't know yet. */
export const whatOf = (action: string): string =>
  Object.hasOwn(WHAT, action) ? WHAT[action as StaffAction] : 'Changed something';

/** Whom or what it was about, when that isn't who did it. */
export const aboutOf = ({ action, about }: Line): string | undefined =>
  OWN.includes(action) ? undefined : (about.name ?? undefined);

/** The page of the user or the role. */
export function pageOf({ action, about }: Line): string | undefined {
  if (about.opens === null) return undefined;
  return `${ABOUT_A_ROLE.includes(action) ? ROLES : PAGES.users.href}/${about.opens}`;
}

/** "can now see a full NIN", "can no longer suspend a lender" */
function rights(old: LineValues, now: LineValues): string[] {
  const [before, after] = [old.rights, now.rights];
  if (!Array.isArray(before) || !Array.isArray(after)) return [];
  return (Object.keys(RIGHTS) as StaffRight[]).flatMap((right) => {
    if (before.includes(right) === after.includes(right)) return [];
    return [`${after.includes(right) ? 'can now' : 'can no longer'} ${RIGHTS[right]}`];
  });
}

/** "can see a full NIN", for a role that is new. */
const rightsIn = ({ rights: all }: LineValues): string[] =>
  (Object.keys(RIGHTS) as StaffRight[]).flatMap((right) =>
    Array.isArray(all) && all.includes(right) ? [`can ${RIGHTS[right]}`] : [],
  );

/** What stands after the name: what changed, and why. */
export function detailsOf({ action, old, new: now, reason }: Line): string[] {
  return [
    ...renamed(old, now),
    ...change('role', textIn(old, 'role'), textIn(now, 'role')),
    ...change('email', textIn(old, 'email'), textIn(now, 'email')),
    ...(action === 'staff_role_edited'
      ? [...levels(FEATURES, old, now, (level) => levelOf(level).label), ...rights(old, now)]
      : []),
    ...(action === 'staff_role_made' ? rightsIn(now) : []),
    ...(reason === null ? [] : [reason]),
  ];
}
