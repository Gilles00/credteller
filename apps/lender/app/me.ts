import { cookies } from 'next/headers';

import type { Access } from '@credteller/core/access';
import { MADE_UP_COOKIE, madeUpPerson } from '@credteller/core/made-up';

/** The features of a lender's roles (docs/mvp-spec/02-users-and-roles.md). */
export type Feature =
  | 'collections'
  | 'borrowers'
  | 'applications'
  | 'approve'
  | 'loans'
  | 'lateLoans'
  | 'checks'
  | 'network'
  | 'reports'
  | 'loanSettings'
  | 'closeDay'
  | 'plan'
  | 'users';

export interface Me {
  name: string;
  role: string;
  /** Who can change the role. */
  owner: string;
  business: string;
  branches: readonly [string, ...string[]];
  plan: 'loan-management' | 'network-only';
  /** How a lender on Network only keeps the network up to date. */
  updates: 'typed' | 'file';
  /** What the role allows, within the plan. */
  access: Access<Feature>;
  records: { tone: 'success' | 'warning' | 'error'; title: string; detail: string };
}

const OWNER: Me = {
  name: 'Brian Kato',
  role: 'Owner',
  owner: 'Brian Kato',
  business: 'Kato Quick Loans',
  branches: ['Mbarara', 'Ishaka'],
  plan: 'loan-management',
  updates: 'typed',
  access: {
    collections: 'change',
    borrowers: 'change',
    applications: 'change',
    approve: 'change',
    loans: 'change',
    lateLoans: 'change',
    checks: 'change',
    network: 'change',
    reports: 'see',
    loanSettings: 'change',
    closeDay: 'change',
    plan: 'change',
    users: 'change',
  },
  records: { tone: 'success', title: 'Your records: 94% up to date', detail: '2 loans need attention' },
};

const NETWORK_ONLY_OWNER: Me = {
  ...OWNER,
  name: 'Ritah Nankya',
  owner: 'Ritah Nankya',
  business: 'Ntinda Small Loans',
  branches: ['Kampala'],
  plan: 'network-only',
  access: { borrowers: 'change', checks: 'change', network: 'change', plan: 'change', users: 'change' },
  records: { tone: 'warning', title: 'Your records: 100% up to date', detail: 'Weekly update due today' },
};

// The people of the examples in Figma. None of them is real.
const PEOPLE: Readonly<Record<string, Me>> = {
  cashier: {
    ...OWNER,
    name: 'Patience Atuhaire',
    role: 'Cashier',
    branches: ['Mbarara'],
    // Closing the day is for their own day only, which a level can't say: the server decides it (M6.7).
    access: { collections: 'change', borrowers: 'see', loans: 'see', closeDay: 'change' },
  },
  accountant: {
    ...OWNER,
    name: 'Amina Nakku',
    role: 'Accountant',
    access: { collections: 'see', loans: 'see', reports: 'see', closeDay: 'see', plan: 'change' },
  },
  'network-only': NETWORK_ONLY_OWNER,
  checker: {
    ...NETWORK_ONLY_OWNER,
    name: 'Joan Atim',
    role: 'Checker',
    access: { borrowers: 'see', checks: 'change' },
  },
  uploader: {
    ...NETWORK_ONLY_OWNER,
    updates: 'file',
    records: { tone: 'warning', title: 'Upload due today', detail: 'Last upload 7 days ago' },
  },
};

/** Who is signed in. A made-up owner until M1.3; then the server says it. */
export async function whoIsIt(): Promise<Me> {
  return madeUpPerson(PEOPLE, OWNER, (await cookies()).get(MADE_UP_COOKIE)?.value, process.env);
}
