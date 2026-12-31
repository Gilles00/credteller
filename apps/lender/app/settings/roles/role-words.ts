// The words for a lender's roles: what one is for, and in a sentence what it can and can't do.
import type { LenderAccess, Roles } from '@credteller/api-client';
import { inARow } from '@credteller/core/text';
import type { Segment } from '@credteller/ui';

import type { Me } from '../../me.ts';
import { FEATURES } from '../users/user-words.ts';

export type Role = Roles['roles'][number];
export type Feature = keyof LenderAccess;
type Level = LenderAccess[Feature];

// As Figma has them (9): the first on a desktop, the second on a phone. The two of Network only follow 12.
const READY: Readonly<Record<string, readonly [string, string]>> = {
  'Branch manager': [
    'Runs a branch: approves loans, answers disputes, sees reports',
    'Runs a branch and approves loans',
  ],
  'Loan officer': [
    'Registers borrowers, takes applications, follows up late loans',
    'Borrowers, applications and follow-ups',
  ],
  Cashier: ['Records repayments and gives receipts', 'Repayments and receipts'],
  Accountant: ['Sees loans and reports, and pays CredTeller', 'Reports, and paying CredTeller'],
  'Records officer': [
    'Registers borrowers, checks them, sends updates and answers disputes',
    'Borrowers, checks and updates',
  ],
  Checker: ['Checks borrowers on the network', 'Borrower checks'],
};
export const OWNER = {
  desktop: 'Everything, including users and what you pay CredTeller',
  phone: "Everything. Can't be changed",
} as const;

// "A field officer takes applications, …" (10)
const DOES: Partial<Record<Feature, string>> = {
  collections: 'records repayments',
  borrowers: 'registers borrowers',
  applications: 'takes applications',
  approve: 'approves loans and pays them out',
  loans: 'changes loans',
  late_loans: 'follows up late loans',
  checks: 'checks borrowers',
  network: 'sends updates to the network',
  loan_settings: 'changes the loan settings',
  billing: 'pays CredTeller',
};
const SEES: Record<Feature, string> = {
  collections: 'repayments',
  borrowers: 'borrowers',
  applications: 'applications',
  approve: 'approvals',
  loans: 'loans',
  late_loans: 'late loans',
  checks: 'checks',
  network: 'network updates',
  reports: 'reports',
  loan_settings: 'the loan settings',
  billing: 'payments to CredTeller',
};
// Only the three that Figma names. The rest is in the list next to it.
const CANT: Partial<Record<Feature, string>> = {
  approve: 'approve loans',
  checks: 'check borrowers on the network',
  reports: 'see reports',
};

// "field officer", but "IT officer".
const lower = (name: string): string => (/^.\p{Lu}/u.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1));
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function does(access: LenderAccess): string[] {
  const names = FEATURES.map(({ feature }) => feature);
  const sees = names.filter((feature) => access[feature] === 'see' || (access[feature] === 'change' && !DOES[feature]));
  return [
    ...names.flatMap((feature) => (access[feature] === 'change' ? (DOES[feature] ?? []) : [])),
    ...(sees.length > 0 ? [`sees ${inARow(sees.map((feature) => SEES[feature]))}`] : []),
  ];
}

// What someone sees is a row of its own, with an "and" in it.
const together = (parts: readonly string[]): string =>
  parts.length > 1 && parts.at(-1)?.includes(' and ')
    ? `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1) ?? ''}`
    : inARow(parts);

/** "A field officer takes applications and follows up late loans. They can't approve loans or see reports." */
export function inShort(name: string, access: LenderAccess, features: readonly Feature[]): string {
  const typed = name.trim();
  const who = typed === '' ? 'This role' : `${/^[aeiou]/i.test(typed) ? 'An' : 'A'} ${lower(typed)}`;
  const can = does(access);
  if (can.length === 0) return `${who} can't see or change anything yet.`;
  const cant = features.flatMap((feature) => (access[feature] === 'no' ? (CANT[feature] ?? []) : []));
  const last = cant.at(-1) ?? '';
  const list = cant.length > 1 ? `${cant.slice(0, -1).join(', ')} or ${last}` : last;
  return `${who} ${together(can)}.${cant.length > 0 ? ` They can't ${list}.` : ''}`;
}

/** What a role is for. One that the owner made or changed says what it does. */
export function whatFor({ name, ready_made: ready, access }: Role): { desktop: string; phone: string } {
  const drawn = ready && Object.hasOwn(READY, name) ? READY[name] : undefined;
  if (drawn) return { desktop: drawn[0], phone: drawn[1] };
  const text = capital(together(does(access))) || 'Nothing yet';
  return { desktop: text, phone: text };
}

/** "Ready-made" */
export const kindOf = ({ ready_made: ready, made_from: from }: Role): string =>
  ready ? 'Ready-made' : from === null ? 'Made by you' : `Changed from ${from}`;

/** "1 user", and who is off: they still have it. */
export function whoHasIt({ users, users_off: off }: Pick<Role, 'users' | 'users_off'>): string {
  return `${String(users)} ${users === 1 ? 'user' : 'users'}${off > 0 ? `, ${String(off)} off` : ''}`;
}

export const planOf = ({ plan }: Pick<Me, 'plan'>): string =>
  plan === 'loan-management' ? 'Loan management' : 'Network only';

/** The small line under a feature. On a phone only some have one, as Figma draws it. */
export const HELP: Readonly<Partial<Record<Feature, { text: string; alsoOnPhone?: boolean }>>> = {
  collections: { text: 'Records repayments, gives receipts' },
  borrowers: { text: 'Adds and changes borrowers' },
  applications: { text: 'Takes and checks applications' },
  approve: { text: 'Says yes to a loan', alsoOnPhone: true },
  loans: { text: 'Changes a loan or its dates' },
  late_loans: { text: 'Logs calls and visits' },
  checks: { text: 'Uses the checks in your plan', alsoOnPhone: true },
  network: { text: 'Sends updates, answers disputes' },
  loan_settings: { text: 'Loan types, ID numbers, SMS', alsoOnPhone: true },
  billing: { text: 'Pays CredTeller', alsoOnPhone: true },
};

const NO = { value: 'no', label: 'No' } as const;
const SEE = { value: 'see', label: 'See' } as const;
const CHANGE = { value: 'change', label: 'Change' } as const;

/** What can be chosen: reports are only looked at, and approving or checking is done or not. */
export function levelsFor(feature: Feature): readonly Segment<Level>[] {
  if (feature === 'reports') return [NO, SEE];
  if (feature === 'approve' || feature === 'checks') return [NO, { value: 'change', label: 'Yes' }];
  return [NO, SEE, CHANGE];
}
