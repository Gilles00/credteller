// The words for the roles of CredTeller's staff: what one is for, and in short what it can and can't do.
import type { StaffAccess, StaffRight, StaffRole } from '@credteller/api-client';
import { inARow } from '@credteller/core/text';
import type { Segment } from '@credteller/ui';

import { FEATURES, doesIn, roleText, seesIn } from '../staff-words.ts';

export type Feature = keyof StaffAccess;
type Level = StaffAccess[Feature];
type Can = Pick<StaffRole, 'access' | 'rights'>;

const NAMES = FEATURES.map(({ feature }) => feature);
export const NOTHING = Object.fromEntries(NAMES.map((feature) => [feature, 'no'])) as StaffAccess;

interface Ready {
  text: string;
  change?: readonly Feature[];
  see?: readonly Feature[];
  rights?: readonly StaffRight[];
}
// As Figma has them (34), and what each of them can do when it is still as we made it.
const READY: Readonly<Record<string, Ready>> = {
  verification_officer: {
    text: 'Checks new lenders and their documents',
    change: ['verification'],
    see: ['lenders', 'places'],
  },
  disputes_and_consent_officer: {
    text: 'Decides disputes, audits consent forms and follows up flags',
    change: ['disputes', 'consent_audit', 'flags'],
    see: ['lenders', 'network'],
    rights: ['see_full_nin'],
  },
  finance_officer: {
    text: 'Sorts out payments, sets plans, prices and commission',
    change: ['payments', 'plans', 'free_access', 'sales_reps'],
    see: ['lenders', 'places'],
  },
  support: {
    text: 'Answers lenders and logs calls. Sees their account and payments',
    change: ['lenders', 'lender_feedback'],
    see: ['verification', 'network', 'disputes', 'payments', 'places'],
  },
  sales_rep: { text: 'Brings in lenders, trains them, follows up on use and payment', rights: ['work_as_sales_rep'] },
  viewer: { text: "Sees every page. Can't change anything or see a full NIN", see: NAMES },
};

const asMade = ({ change = [], see = [], rights = [] }: Ready, role: Can): boolean =>
  NAMES.every(
    (feature) => role.access[feature] === (change.includes(feature) ? 'change' : see.includes(feature) ? 'see' : 'no'),
  ) &&
  role.rights.length === rights.length &&
  rights.every((right) => role.rights.includes(right));

/** What a role is for. One that a main admin made or changed says what it can do. */
export function whatFor(role: StaffRole): string {
  if (role.is_main_admin) return 'Everything, including users and roles';
  const { ready_made: name } = role;
  const ready = name !== null && Object.hasOwn(READY, name) ? READY[name] : undefined;
  return ready && asMade(ready, role) ? ready.text : roleText(role);
}

/** "Changes 1, sees 2" */
export function howMany({ is_main_admin: mainAdmin, access, rights }: StaffRole): string {
  if (mainAdmin) return 'All';
  const count = (level: Level): number => NAMES.filter((feature) => access[feature] === level).length;
  const [changes, sees] = [count('change'), count('see')];
  const parts = [...(changes > 0 ? [`changes ${String(changes)}`] : []), ...(sees > 0 ? [`sees ${String(sees)}`] : [])];
  const own = rights.includes('work_as_sales_rep');
  if (parts.length === 0) return own ? 'Own lenders only' : 'None';
  const text = [...(own ? ['own lenders'] : []), ...parts].join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "1 user", and who is off: they still have it. */
export const whoHasIt = ({ users, users_off: off }: Pick<StaffRole, 'users' | 'users_off'>): string =>
  `${String(users)} ${users === 1 ? 'user' : 'users'}${off > 0 ? `, ${String(off)} off` : ''}`;

export const kindOf = ({ ready_made: ready, is_main_admin: mainAdmin }: StaffRole): string =>
  mainAdmin ? "Ready-made · can't be changed" : ready === null ? 'Made by a main admin' : 'Ready-made';

/** "Regional support can log calls with lenders. It can see payments. It can't see settings or the audit log." (35) */
export function inShort(typed: string, { access, rights }: Can): string {
  const name = typed.trim() === '' ? 'This role' : typed.trim();
  const does = doesIn({ access, rights });
  const sees = seesIn(access);
  if (does.length + sees.length === 0) return `${name} can't see or change anything yet.`;
  const no = (...features: Feature[]): boolean => features.every((feature) => access[feature] === 'no');
  const cant = [
    ...(no('consent_audit') ? ['consent forms'] : []),
    ...(no('plans', 'free_access', 'rules') ? ['settings'] : []),
    ...(no('sales_reps') && !rights.includes('work_as_sales_rep') ? ['commission'] : []),
    ...(no('audit_log') ? ['the audit log'] : []),
  ];
  const can = [...(does.length > 0 ? [inARow(does)] : []), ...(sees.length > 0 ? [`see ${inARow(sees)}`] : [])];
  return [
    ...can.map((what, at) => `${at === 0 ? name : 'It'} can ${what}.`),
    ...(cant.length > 0 ? [`It can't see ${inARow(cant, 'or')}.`] : []),
  ].join(' ');
}

const SAVES = 'Change saves new settings';
/** The small line under a feature (35). */
export const HELP: Readonly<Record<Feature, string>> = {
  lenders: 'Change logs calls and notes',
  verification: 'Change verifies a lender',
  network: 'What was sent, by lender and town',
  disputes: 'Change decides a dispute',
  consent_audit: 'Change passes or fails a form',
  flags: 'Change closes a flag',
  payments: 'Change sorts out a payment',
  plans: SAVES,
  free_access: SAVES,
  sales_reps: 'Change approves and pays commission',
  lender_feedback: 'Change answers a lender',
  places: 'Change adds and edits towns',
  rules: SAVES,
  audit_log: 'Nobody can change it',
};

export const EXTRA: readonly { right: StaffRight; name: string; help: string }[] = [
  { right: 'see_full_nin', name: 'See a full NIN', help: 'Each time is logged' },
  { right: 'suspend_lender', name: 'Suspend a lender', help: 'Needs Change on Flags too' },
  { right: 'turn_network_off', name: 'Turn the network off', help: 'Stops all checks and updates' },
  {
    right: 'work_as_sales_rep',
    name: 'Work as a sales rep',
    help: 'Has own towns and lenders, and earns commission',
  },
];

const NO = { value: 'no', label: 'No' } as const;
const SEE = { value: 'see', label: 'See' } as const;
export const NO_OR_YES: readonly Segment<'no' | 'yes'>[] = [NO, { value: 'yes', label: 'Yes' }];

export const levelsFor = (feature: Feature): readonly Segment<Level>[] =>
  feature === 'network' || feature === 'audit_log' ? [NO, SEE] : [NO, SEE, { value: 'change', label: 'Change' }];
