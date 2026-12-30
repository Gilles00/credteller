import {
  Building2,
  CalendarDays,
  ChartColumn,
  CircleAlert,
  Clock,
  FileText,
  Handshake,
  House,
  MapPin,
  MessageSquareWarning,
  Send,
  Settings,
  ShieldCheck,
  UserCog,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

import { opens, type OpenedBy } from '@credteller/core/access';

import type { Feature, Me } from './me.ts';

// Every page of the console that a menu leads to, and the features that open it (docs/mvp-spec/02-users-and-roles.md).
// The menus hide the other pages. That protects nothing: the server refuses them.
export interface Page {
  href: string;
  /** As the sidebar and the title call it. */
  label: string;
  /** As the bottom of a phone calls it, when that is shorter. */
  short?: string;
  icon: LucideIcon;
  openedBy: OpenedBy<Feature>;
}

const STAFF = {
  lenders: { href: '/lenders', label: 'Lenders', icon: Building2, openedBy: ['lenders'] },
  verification: { href: '/verification', label: 'Verification', icon: ShieldCheck, openedBy: ['verification'] },
  network: { href: '/network', label: 'Network', icon: Send, openedBy: ['network'] },
  disputes: { href: '/disputes', label: 'Disputes', icon: MessageSquareWarning, openedBy: ['disputes'] },
  consentAudit: { href: '/consent-audit', label: 'Consent audit', icon: FileText, openedBy: ['consent_audit'] },
  flags: { href: '/flags', label: 'Flags', icon: CircleAlert, openedBy: ['flags'] },
  payments: { href: '/payments', label: 'Payments', icon: Wallet, openedBy: ['payments'] },
  // What lenders say is a part of this page.
  salesReps: { href: '/sales-reps', label: 'Sales reps', icon: Handshake, openedBy: ['sales_reps', 'lender_feedback'] },
  places: { href: '/places', label: 'Places', icon: MapPin, openedBy: ['places'] },
  settings: { href: '/settings', label: 'Settings', icon: Settings, openedBy: ['plans', 'free_access', 'rules'] },
  users: { href: '/users', label: 'Users', icon: UserCog, openedBy: ['users'] },
  auditLog: { href: '/audit-log', label: 'Audit log', icon: Clock, openedBy: ['audit_log'] },
} as const satisfies Record<string, Page>;

const SALES = {
  today: { href: '/today', label: 'Today', icon: House, openedBy: ['sales'] },
  myLenders: { href: '/my-lenders', label: 'My lenders', short: 'Lenders', icon: Building2, openedBy: ['sales'] },
  followUps: { href: '/follow-ups', label: 'Follow-ups', icon: CalendarDays, openedBy: ['sales'] },
  performance: { href: '/performance', label: 'Performance', short: 'Results', icon: ChartColumn, openedBy: ['sales'] },
  commission: { href: '/commission', label: 'Commission', icon: Wallet, openedBy: ['sales'] },
} as const satisfies Record<string, Page>;

const LIST = {
  // Whoever can open one of the others.
  overview: {
    href: '/',
    label: 'Overview',
    icon: House,
    openedBy: Object.values(STAFF).flatMap(({ openedBy }): readonly Feature[] => openedBy),
  },
  ...STAFF,
  ...SALES,
  more: { href: '/more', label: 'More', icon: Settings, openedBy: 'everyone' },
} as const satisfies Record<string, Page>;

export type PageId = keyof typeof LIST;
export const PAGES: Readonly<Record<PageId, Page>> = LIST;

const idsOf = <Id extends PageId>(pages: Record<Id, Page>): Id[] => Object.keys(pages) as Id[];

export const pageAt = (href: string): PageId | undefined => idsOf(PAGES).find((id) => PAGES[id].href === href);
export const canOpen = (me: Me, id: PageId): boolean => opens(me.access, PAGES[id].openedBy);

export interface Menus {
  /** Whose screens these are, beside the name. */
  tag: 'Admin' | 'Sales';
  /** The sidebar of a desktop: the groups have a title only for someone who has both. */
  side: readonly { title?: string; items: readonly PageId[] }[];
  /** The bottom of a phone. */
  bar: readonly PageId[];
  /** What doesn't fit there, on the page More. */
  more: readonly PageId[];
  first: PageId;
}

export function menusFor(me: Me): Menus {
  const mine = (ids: readonly PageId[]): PageId[] => ids.filter((id) => canOpen(me, id));
  const [staff, sales] = [mine(['overview', ...idsOf(STAFF)]), mine(idsOf(SALES))];
  const all = [...staff, ...sales];
  const fits = all.length <= 5;
  const both = staff.length > 0 && sales.length > 0;
  return {
    tag: staff.length > 0 ? 'Admin' : 'Sales',
    side: both
      ? [
          { title: 'Admin', items: staff },
          { title: 'Sales', items: sales },
        ]
      : [{ items: all }],
    bar: fits ? all : [...all.slice(0, 4), 'more'],
    more: fits ? [] : all.slice(4),
    first: all[0] ?? 'more',
  };
}
