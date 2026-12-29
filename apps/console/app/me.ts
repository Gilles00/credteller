import { cookies } from 'next/headers';

import type { Access } from '@credteller/core/access';
import { MADE_UP_COOKIE, madeUpPerson } from '@credteller/core/made-up';

/** The features of CredTeller's own roles (docs/mvp-spec/02-users-and-roles.md). */
export const STAFF_FEATURES = [
  'lenders',
  'verification',
  'network',
  'disputes',
  'consentAudit',
  'flags',
  'payments',
  'plansAndPrices',
  'freeAccess',
  'rules',
  'places',
  'salesReps',
  'whatLendersSay',
  'auditLog',
  'users',
] as const;

/** `sales` is the extra right to work as a sales rep, which any role can have. */
export type Feature = (typeof STAFF_FEATURES)[number] | 'sales';

export interface Me {
  name: string;
  role: string;
  /** Who can change the role. */
  mainAdmin: string;
  /** A sales rep's own towns. */
  towns: readonly string[];
  access: Access<Feature>;
}

const ADMIN: Me = {
  name: 'Sarah Nambi',
  role: 'Admin',
  mainAdmin: 'Sarah Nambi',
  towns: [],
  access: {
    ...Object.fromEntries(STAFF_FEATURES.map((feature) => [feature, 'change'])),
    network: 'see',
    auditLog: 'see',
  },
};

const FINANCE: Me = {
  ...ADMIN,
  name: 'Peace Akello',
  role: 'Finance officer',
  access: {
    lenders: 'see',
    payments: 'change',
    plansAndPrices: 'change',
    freeAccess: 'change',
    places: 'see',
    salesReps: 'change',
  },
};

// The people of the examples in Figma. None of them is real.
const PEOPLE: Readonly<Record<string, Me>> = {
  finance: FINANCE,
  'sales-rep': {
    ...ADMIN,
    name: 'Esther Nakimuli',
    role: 'Sales rep',
    towns: ['Kampala', 'Masaka', 'Kyotera'],
    access: { sales: 'change' },
  },
  both: { ...FINANCE, towns: ['Jinja'], access: { ...FINANCE.access, sales: 'change' } },
};

/** Who is signed in. A made-up admin until M1.4; then the server says it. */
export async function whoIsIt(): Promise<Me> {
  return madeUpPerson(PEOPLE, ADMIN, (await cookies()).get(MADE_UP_COOKIE)?.value, process.env);
}
