// The words for CredTeller's staff: what a role can do, what someone works on, and what another role changes.
import { invitedStatus, type Status } from '@credteller/account';
import type { StaffAccess, StaffRight, StaffRole, StaffUser } from '@credteller/api-client';
import { capital, inARow } from '@credteller/core/text';
import type { TagTone } from '@credteller/ui';

type Feature = keyof StaffAccess;
type Role = Pick<StaffRole, 'is_main_admin' | 'access' | 'rights'>;

interface Words {
  /** As Figma calls it on the page of a user (31). */
  name: string;
  /** After "See". */
  sees: string;
  /** What someone does who can change it. Nobody can change the two without one. */
  does?: string;
}

// In the order of 31. Every feature is here, because the compiler asks for it.
const WORDS: Readonly<Record<Feature, Words>> = {
  lenders: { name: 'Lenders', sees: 'lenders', does: 'log calls with lenders' },
  verification: { name: 'Verification', sees: 'verification', does: 'verify lenders' },
  network: { name: 'Network', sees: 'the network' },
  disputes: { name: 'Disputes', sees: 'disputes', does: 'decide disputes' },
  consent_audit: { name: 'Consent audit', sees: 'the consent audit', does: 'audit consent forms' },
  flags: { name: 'Flags', sees: 'flags', does: 'close flags' },
  payments: { name: 'Payments', sees: 'payments', does: 'record payments' },
  plans: { name: 'Plans and prices', sees: 'plans and prices', does: 'change plans and prices' },
  free_access: { name: 'Free access', sees: 'free access', does: 'give free access' },
  sales_reps: {
    name: 'Sales reps and commission',
    sees: 'sales reps and commission',
    does: 'look after sales reps and commission',
  },
  lender_feedback: { name: 'What lenders say', sees: 'what lenders say', does: 'answer what lenders say' },
  places: { name: 'Places', sees: 'places', does: 'change places' },
  rules: {
    name: 'Loan management and network rules',
    sees: 'the loan management and network rules',
    does: 'change the loan management and network rules',
  },
  audit_log: { name: 'Audit log', sees: 'the audit log' },
};
const ORDER = Object.keys(WORDS) as Feature[];
export const FEATURES = ORDER.map((feature) => ({ feature, name: WORDS[feature].name }));

const RIGHTS: Readonly<Record<StaffRight, string>> = {
  see_full_nin: 'see a full NIN',
  suspend_lender: 'suspend a lender',
  turn_network_off: 'turn the network off',
  work_as_sales_rep: 'work as a sales rep with their own lenders',
};
const ALL_RIGHTS = Object.keys(RIGHTS) as StaffRight[];

export function levelOf(level: StaffAccess[Feature]): { tone: TagTone; label: string } {
  if (level === 'change') return { tone: 'success', label: 'Can change' };
  return level === 'see' ? { tone: 'info', label: 'Can see' } : { tone: 'neutral', label: 'No access' };
}

const doesOf = (feature: Feature, access: StaffAccess): string[] => {
  const { does } = WORDS[feature];
  return access[feature] === 'change' && does ? [does] : [];
};
/** What a role does: "log calls with lenders", "see a full NIN". */
export const doesIn = ({ access, rights }: Pick<Role, 'access' | 'rights'>): string[] => [
  ...ORDER.flatMap((feature) => doesOf(feature, access)),
  ...ALL_RIGHTS.filter((right) => rights.includes(right)).map((right) => RIGHTS[right]),
];
/** What it only looks at: "payments", "the audit log". */
export const seesIn = (access: StaffAccess): string[] =>
  ORDER.filter((feature) => access[feature] !== 'no' && doesOf(feature, access).length === 0).map(
    (feature) => WORDS[feature].sees,
  );
const EVERYTHING = 'everything in this console, and add staff or change what they can do';

/** "Log calls with lenders and answer what lenders say. See verification and payments. No settings, no full NIN." (29) */
export function roleText({ is_main_admin: mainAdmin, access, rights }: Role): string {
  if (mainAdmin) return `Do ${EVERYTHING}.`;
  const does = doesIn({ access, rights });
  const sees = seesIn(access);
  const without = [
    ...((['plans', 'free_access', 'rules'] as const).every((feature) => access[feature] === 'no')
      ? ['no settings']
      : []),
    ...(rights.includes('see_full_nin') ? [] : ['no full NIN']),
  ];
  return [
    ...(does.length > 0 ? [`${capital(inARow(does))}.`] : []),
    ...(sees.length > 0 ? [`See ${inARow(sees)}.`] : []),
    ...(without.length > 0 ? [`${capital(without.join(', '))}.`] : []),
  ].join(' ');
}

const MOST = 3;

/** The column "Works on" (28). The towns of a sales rep come with the sales reps. */
export function worksOn({ is_main_admin: mainAdmin, access, rights }: Role): string {
  if (mainAdmin) return 'Everything';
  const changes = [
    ...ORDER.filter((feature) => access[feature] === 'change').map((feature) => WORDS[feature].name),
    ...(rights.includes('turn_network_off') ? ['Turning the network off'] : []),
  ];
  const sells = rights.includes('work_as_sales_rep');
  if (changes.length === 0) {
    const sees = ORDER.some((feature) => access[feature] === 'see');
    if (sells) return sees ? "Own lenders. Sees the rest, can't change it" : 'Own lenders only';
    return sees ? "Sees, can't change" : 'Nothing yet';
  }
  const all = [...changes, ...(sells ? ['Own lenders'] : [])];
  const shown = all.length > MOST ? [...all.slice(0, MOST), `${String(all.length - MOST)} more`] : all;
  return capital(shown.map((name) => name.toLowerCase()).join(', '));
}

const RANK = { no: 0, see: 1, change: 2 } as const;

/** What someone can do with the first that they can't with the second. */
function more(has: Role, than: Role): string {
  const higher = ORDER.filter((feature) => RANK[has.access[feature]] > RANK[than.access[feature]]);
  const does = higher.flatMap((feature) => doesOf(feature, has.access));
  const sees = higher.filter((feature) => than.access[feature] === 'no' && doesOf(feature, has.access).length === 0);
  const rights = ALL_RIGHTS.filter((right) => has.rights.includes(right) && !than.rights.includes(right));
  return inARow([
    ...does,
    ...rights.map((right) => RIGHTS[right]),
    ...(sees.length > 0 ? [`see ${inARow(sees.map((feature) => WORDS[feature].sees))}`] : []),
  ]);
}

/** "James can decide disputes, audit consent forms and close flags. James can no longer verify lenders." (32) */
export function whatChanges(first: string, before: Role, after: Role): string {
  if (after.is_main_admin) {
    return `${first} can do ${EVERYTHING}. The next time that ${first} signs in, it is with an authenticator app.`;
  }
  if (before.is_main_admin) {
    return `${first} is no longer a main admin, and can't add staff or change what they can do. What ${first} can do: ${roleText(after)}`;
  }
  const [gains, loses] = [more(after, before), more(before, after)];
  const said = [...(gains ? [`${first} can ${gains}.`] : []), ...(loses ? [`${first} can no longer ${loses}.`] : [])];
  return said.length > 0 ? said.join(' ') : `The role has another name. ${first} can do the same as before.`;
}

/** The rights that are given one by one, for the page of a user (31). Only those of the role: 31 draws none for a role without. */
export const rightsOf = ({ rights }: Pick<StaffRole, 'rights'>): string[] =>
  ALL_RIGHTS.filter((right) => rights.includes(right)).map((right) => capital(RIGHTS[right]));

// What someone did, by the name in the record. M1.7b brings the words for all of them, with who or what it was about.
export const DID: Readonly<Record<string, string>> = {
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

/** The tag of a member of staff. */
export function statusOf({ status, invitation }: Pick<StaffUser, 'status' | 'invitation'>): Status {
  if (status === 'active') return { tone: 'success', label: 'Active' };
  return status === 'invited' ? invitedStatus(invitation) : { tone: 'neutral', label: 'Access off' };
}

const HIDDEN = '•';

/** The middle of a number is hidden, so whoever types a whole one finds everyone whose visible figures fit. */
function isNumber(typed: string, phone: string | null): boolean {
  const figures = typed.replace(/[\s+-]/g, '').replace(/^256/, '0');
  if (!/^\d{3,}$/.test(figures) || phone === null) return false;
  const number = phone.replaceAll(' ', '');
  for (let at = 0; at + figures.length <= number.length; at += 1) {
    const part = Array.from(figures, (_, n) => number.charAt(at + n));
    const fits = part.every((sign, n) => sign === HIDDEN || sign === figures[n]);
    if (fits && part.filter((sign) => sign !== HIDDEN).length >= 3) return true;
  }
  return false;
}

/** For the search: "Name, phone, email or role". */
export function isFound(typed: string, { name, email, phone }: StaffUser, role: string): boolean {
  const text = typed.trim().toLowerCase();
  return [name, email, role].some((one) => one.toLowerCase().includes(text)) || isNumber(typed, phone);
}
