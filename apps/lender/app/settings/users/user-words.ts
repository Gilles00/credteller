// The words for a lender's users: what a role can do, where someone works, and what became of an invitation.
import type { User, Users } from '@credteller/api-client';
import type { TagTone } from '@credteller/ui';

import type { Me } from '../../me.ts';

type Access = Users['roles'][number]['access'];
type Feature = keyof Access;

// What a level of a feature lets someone do. The cashier's are Figma's (Users and roles 2), the others follow them.
const CHANGES: Partial<Record<Feature, string>> = {
  collections: 'record repayments and give receipts',
  borrowers: 'add and change borrowers',
  applications: 'take applications',
  approve: 'approve and pay out',
  loans: 'change loans',
  late_loans: 'follow up late loans',
  checks: 'check borrowers',
  network: 'keep the network up to date',
  loan_settings: 'change the loan settings',
  billing: 'pay CredTeller',
};
// Every feature is here, because the text ends with "Nothing else."
const SEES: Record<Feature, string> = {
  collections: 'repayments',
  borrowers: 'borrowers',
  applications: 'applications',
  approve: 'approvals',
  loans: 'loans',
  late_loans: 'late loans',
  checks: 'checks of borrowers',
  network: 'network updates',
  reports: 'reports',
  loan_settings: 'loan settings',
  billing: 'payments to CredTeller',
};
const ORDER: readonly Feature[] = [
  'collections',
  'borrowers',
  'applications',
  'approve',
  'loans',
  'late_loans',
  'checks',
  'network',
  'reports',
  'loan_settings',
  'billing',
];

export function inARow(words: readonly string[]): string {
  const last = words.at(-1) ?? '';
  return words.length < 2 ? last : `${words.slice(0, -1).join(', ')} and ${last}`;
}
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "What a cashier can do" */
export function roleTitle(role: string): string {
  return `What ${/^[aeiou]/i.test(role) ? 'an' : 'a'} ${role.charAt(0).toLowerCase()}${role.slice(1)} can do`;
}

/** "Record repayments and give receipts. See borrowers and loans at Mbarara. Nothing else." */
export function roleText(access: Access, where: string | undefined): string {
  const changes = ORDER.flatMap((feature) => (access[feature] === 'change' ? (CHANGES[feature] ?? []) : []));
  const sees = ORDER.flatMap((feature) => {
    const level = access[feature];
    return level === 'see' || (level === 'change' && !CHANGES[feature]) ? SEES[feature] : [];
  });
  const place = where === undefined ? '' : ` at ${where}`;
  // The place is said once: with what they see, or else with what they do.
  const does = changes.length > 0 ? [`${capital(inARow(changes))}${sees.length > 0 ? '' : place}.`] : [];
  const looks = sees.length > 0 ? [`See ${inARow(sees)}${place}.`] : [];
  return [...does, ...looks, 'Nothing else.'].join(' ');
}

// As Figma calls them on the page of a user (6).
const NAMES: Record<Feature, string> = {
  collections: 'Collections and receipts',
  borrowers: 'Borrowers and consent forms',
  applications: 'Applications',
  approve: 'Approve and pay out',
  loans: 'Loans, interest and schedules',
  late_loans: 'Late loans and follow-ups',
  checks: 'Borrower checks',
  network: 'Network updates and disputes',
  reports: 'Reports',
  loan_settings: 'Loan settings',
  billing: 'Plan, checks and payments',
};
export const FEATURES = ORDER.map((feature) => ({ feature, name: NAMES[feature] }));

export function levelOf(feature: Feature, level: Access[Feature]): { tone: TagTone; label: string } {
  if (level === 'change') return { tone: 'success', label: feature === 'checks' ? 'Yes' : 'Can change' };
  return level === 'see' ? { tone: 'info', label: 'Can see' } : { tone: 'neutral', label: 'No access' };
}

const RANK = { no: 0, see: 1, change: 2 } as const;

/** What someone can do with the first that they can't with the second. */
function more(has: Access, than: Access): string {
  const higher = ORDER.filter((feature) => RANK[has[feature]] > RANK[than[feature]]);
  const does = higher.flatMap((feature) => (has[feature] === 'change' ? (CHANGES[feature] ?? []) : []));
  // Who loses all of it can't see it either.
  const sees = higher.filter((feature) => than[feature] === 'no' && (has[feature] === 'see' || !CHANGES[feature]));
  return inARow([...does, ...(sees.length > 0 ? [`see ${inARow(sees.map((feature) => SEES[feature]))}`] : [])]);
}

/** "Moses can also approve and pay out and see reports. Moses works at Ishaka from now on. Until now it was Mbarara." */
export function whatChanges(
  first: string,
  before: Access,
  after: Access,
  /** Only when the branch is another one: two can have the same name. */
  moves: { from: string; to: string } | undefined,
): string {
  const [gains, loses] = [more(after, before), more(before, after)];
  const said = [
    ...(gains ? [`${first} can also ${gains}.`] : []),
    ...(loses ? [`${first} can no longer ${loses}.`] : []),
    ...(moves ? [`${first} works at ${moves.to} from now on. Until now it was ${moves.from}.`] : []),
  ];
  return said.length > 0 ? said.join(' ') : `The role has another name. ${first} can do the same as before.`;
}

/** For who works at every branch there is. */
export function everyBranch({ branches }: Pick<Me, 'branches'>): string {
  const [first, second, third] = branches;
  return first && !second ? first.name : third ? 'All branches' : 'Both branches';
}

export const branchesOf = (user: Pick<User, 'branches'>, me: Pick<Me, 'branches'>): string =>
  user.branches === null ? everyBranch(me) : user.branches.join(', ');

/** The same inside a sentence: "Loan officer at both branches". */
export const everyBranchInside = (me: Pick<Me, 'branches'>): string =>
  me.branches.length > 1 ? everyBranch(me).toLowerCase() : everyBranch(me);

export const branchesInside = (user: Pick<User, 'branches'>, me: Pick<Me, 'branches'>): string =>
  user.branches === null ? everyBranchInside(me) : user.branches.join(', ');

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;

type Sent = NonNullable<User['invitation']>;
const BACK: Readonly<Record<string, string>> = {
  no_such_address: 'No such address',
  bounced: 'The mailbox refused it',
};

/** What happened to the invitation, for the row "What happened". */
export function whatHappened({ delivery, reason }: Pick<Sent, 'delivery' | 'reason'>): string {
  switch (delivery) {
    case 'waiting':
      return 'On its way';
    case 'sent':
      return 'Sent';
    case 'arrived':
      return 'Arrived';
    case 'ended':
      return 'The 3 days are over';
    case 'not_sent':
      return "We couldn't send it";
    default:
      return (reason !== null && Object.hasOwn(BACK, reason) ? BACK[reason] : undefined) ?? 'It came back';
  }
}

/** The tag of a user, and for a phone what is worth a word more. */
export function statusOf({ status, invitation }: Pick<User, 'status' | 'invitation'>): {
  tone: TagTone;
  label: string;
  more?: string;
} {
  if (status === 'active') return { tone: 'success', label: 'Active' };
  if (status === 'paused') return { tone: 'neutral', label: 'Paused' };
  if (status !== 'invited') return { tone: 'neutral', label: 'Off' };
  if (invitation === null) return { tone: 'info', label: 'Invited' };
  switch (invitation.delivery) {
    case 'did_not_arrive':
      return { tone: 'error', label: 'Did not arrive', more: whatHappened(invitation).toLowerCase() };
    case 'not_sent':
      return { tone: 'error', label: 'Not sent' };
    case 'ended':
      return { tone: 'warning', label: 'Invited', more: 'the link has ended' };
    case 'waiting':
      return { tone: 'info', label: 'Invited', more: 'email on its way' };
    default:
      return { tone: 'info', label: 'Invited', more: 'email sent' };
  }
}
