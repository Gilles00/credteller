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
import type { MenuGroup } from '@credteller/ui';

import { STAFF_FEATURES, type Feature, type Me } from './me.ts';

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

const STAFF: readonly Page[] = [
  { href: '/', label: 'Overview', icon: House, openedBy: STAFF_FEATURES },
  { href: '/lenders', label: 'Lenders', icon: Building2, openedBy: ['lenders'] },
  { href: '/verification', label: 'Verification', icon: ShieldCheck, openedBy: ['verification'] },
  { href: '/network', label: 'Network', icon: Send, openedBy: ['network'] },
  { href: '/disputes', label: 'Disputes', icon: MessageSquareWarning, openedBy: ['disputes'] },
  { href: '/consent-audit', label: 'Consent audit', icon: FileText, openedBy: ['consentAudit'] },
  { href: '/flags', label: 'Flags', icon: CircleAlert, openedBy: ['flags'] },
  { href: '/payments', label: 'Payments', icon: Wallet, openedBy: ['payments'] },
  // What lenders say is a part of this page.
  { href: '/sales-reps', label: 'Sales reps', icon: Handshake, openedBy: ['salesReps', 'whatLendersSay'] },
  { href: '/places', label: 'Places', icon: MapPin, openedBy: ['places'] },
  { href: '/settings', label: 'Settings', icon: Settings, openedBy: ['plansAndPrices', 'freeAccess', 'rules'] },
  { href: '/users', label: 'Users', icon: UserCog, openedBy: ['users'] },
  { href: '/audit-log', label: 'Audit log', icon: Clock, openedBy: ['auditLog'] },
];

const SALES: readonly Page[] = [
  { href: '/today', label: 'Today', icon: House, openedBy: ['sales'] },
  { href: '/my-lenders', label: 'My lenders', short: 'Lenders', icon: Building2, openedBy: ['sales'] },
  { href: '/follow-ups', label: 'Follow-ups', icon: CalendarDays, openedBy: ['sales'] },
  { href: '/performance', label: 'Performance', short: 'Results', icon: ChartColumn, openedBy: ['sales'] },
  { href: '/commission', label: 'Commission', icon: Wallet, openedBy: ['sales'] },
];

const MORE: Page = { href: '/more', label: 'More', icon: Settings, openedBy: 'everyone' };

export const pageAt = (href: string): Page | undefined => [...STAFF, ...SALES, MORE].find((page) => page.href === href);
export const canOpen = (me: Me, page: Page): boolean => opens(me.access, page.openedBy);

export interface Menus {
  /** Whose screens these are, beside the name. */
  tag: 'Admin' | 'Sales';
  /** The sidebar of a desktop: the groups have a title only for someone who has both. */
  side: readonly MenuGroup[];
  /** The bottom of a phone. */
  bar: readonly Page[];
  /** What doesn't fit there, on the page More. */
  more: readonly Page[];
  first: Page;
}

export function menusFor(me: Me): Menus {
  const mine = (pages: readonly Page[]): Page[] => pages.filter((page) => canOpen(me, page));
  const [staff, sales] = [mine(STAFF), mine(SALES)];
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
    bar: fits ? all : [...all.slice(0, 4), MORE],
    more: fits ? [] : all.slice(4),
    first: all[0] ?? MORE,
  };
}
