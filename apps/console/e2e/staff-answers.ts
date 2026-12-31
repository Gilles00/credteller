// CredTeller's staff as the API tells a main admin of them. Everyone is made up.
import type { OneStaffUser, StaffAccess, StaffRole, StaffUser, StaffUsers } from '@credteller/api-client';

import { ADMIN, FINANCE, SALES_REP } from './made-up-answers.ts';

const id = (last: string): string => `6f1e1c1e-0000-4000-8000-0000000000${last}`;
const NOTHING = SALES_REP.access;

const role = (
  last: string,
  name: string,
  ready: string,
  access: Partial<StaffAccess>,
  rights: StaffRole['rights'] = [],
): StaffRole => ({
  id: id(last),
  name,
  ready_made: ready,
  is_main_admin: false,
  access: { ...NOTHING, ...access },
  rights,
  users: 1,
  users_off: 0,
  version: `${ready} 1`,
});

export const MAIN_ADMIN: StaffRole = {
  ...role('a1', 'Main admin', 'main_admin', ADMIN.access, ADMIN.rights),
  is_main_admin: true,
  version: null,
};
export const VERIFICATION = role('a2', 'Verification officer', 'verification_officer', {
  lenders: 'see',
  verification: 'change',
  places: 'see',
});
export const DISPUTES = role(
  'a3',
  'Disputes and consent officer',
  'disputes_and_consent_officer',
  { lenders: 'see', network: 'see', disputes: 'change', consent_audit: 'change', flags: 'change' },
  ['see_full_nin'],
);
const FINANCE_OFFICER = role('a4', 'Finance officer', 'finance_officer', FINANCE.access);
export const SUPPORT = role('a5', 'Support', 'support', {
  lenders: 'change',
  verification: 'see',
  network: 'see',
  disputes: 'see',
  payments: 'see',
  places: 'see',
  lender_feedback: 'change',
});
const SALES = role('a6', 'Sales rep', 'sales_rep', {}, ['work_as_sales_rep']);
const ROLES = [MAIN_ADMIN, VERIFICATION, DISPUTES, FINANCE_OFFICER, SUPPORT, SALES];

const user = (last: string, name: string, { id: role_id }: StaffRole, more: Partial<StaffUser> = {}): StaffUser => ({
  id: id(last),
  name,
  email: `${name.split(' ')[0]?.toLowerCase() ?? ''}@example.com`,
  phone: null,
  is_me: false,
  role_id,
  status: 'active',
  last_sign_in_at: '2025-12-19T13:40:00Z',
  invitation: null,
  ...more,
});
export const JAMES = user('b2', 'James Okot', VERIFICATION, { phone: '0772 ••• 640' });
export const invited = (sent: Partial<NonNullable<StaffUser['invitation']>> = {}): StaffUser =>
  user('b9', 'Isaac Opio', SUPPORT, {
    status: 'invited',
    last_sign_in_at: null,
    invitation: {
      email: 'isaac@example.com',
      sent_at: '2025-12-20T07:00:00Z',
      delivery: 'arrived',
      reason: null,
      ...sent,
    },
  });
export const STAFF: StaffUsers = {
  users: [
    { ...user('b1', ADMIN.name, MAIN_ADMIN), id: ADMIN.id, is_me: true },
    JAMES,
    user('b3', 'Peace Akello', FINANCE_OFFICER),
    user('b4', 'Esther Nakimuli', SALES),
    user('b5', 'Mark Tumwine', SUPPORT, { status: 'off' }),
  ],
  roles: ROLES,
};
export const one = (more: Partial<OneStaffUser> = {}): OneStaffUser => ({
  id: JAMES.id,
  name: JAMES.name,
  email: JAMES.email,
  phone: JAMES.phone,
  is_me: false,
  role_id: VERIFICATION.id,
  status: 'active',
  added_at: '2025-11-03T08:00:00Z',
  added_by: ADMIN.name,
  last_sign_in_at: JAMES.last_sign_in_at,
  has_app: false,
  latest: [
    { action: 'staff_joined', at: '2025-11-03T09:00:00Z' },
    { action: 'something_new', at: '2025-11-02T09:00:00Z' },
  ],
  roles: ROLES,
  ...more,
});
