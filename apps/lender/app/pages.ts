import {
  Bell,
  Building2,
  CalendarCheck,
  ChartColumn,
  ClipboardList,
  HandCoins,
  History,
  House,
  MessageSquareWarning,
  RefreshCw,
  Send,
  Settings,
  Upload,
  UserCog,
  UserPlus,
  UserSearch,
  UserX,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

import { opens, type OpenedBy } from '@credteller/core/access';

import type { Feature, Me } from './me.ts';

// Every page of the lender app that a menu leads to, and the features that open it (docs/mvp-spec/02-users-and-roles.md).
// The menus hide the other pages. That protects nothing: the server refuses them.
export interface Page {
  href: string;
  /** As the sidebar and the title call it. */
  label: string;
  /** As the bottom of a phone calls it, when that is shorter. */
  short?: string;
  icon: LucideIcon;
  openedBy: OpenedBy<Feature>;
  /** On Network only, when it is another feature there. */
  onNetworkOnly?: OpenedBy<Feature>;
  /** The item of the sidebar that is marked, for a page that isn't in it. */
  under?: 'borrowers' | 'settings';
}

const LIST = {
  home: {
    href: '/',
    label: 'Dashboard',
    short: 'Home',
    icon: House,
    // Not for a cashier, whose first page is Collections (Users and roles 5).
    openedBy: ['applications', 'approve', 'late_loans', 'checks', 'network', 'reports', 'billing'],
  },
  collections: { href: '/collections', label: 'Collections', icon: CalendarCheck, openedBy: ['collections'] },
  defaulters: { href: '/defaulters', label: 'Defaulters', icon: UserX, openedBy: ['late_loans'] },
  loans: { href: '/loans', label: 'Loans', icon: HandCoins, openedBy: ['loans'], onNetworkOnly: ['network'] },
  applications: { href: '/applications', label: 'Applications', icon: ClipboardList, openedBy: ['applications'] },
  borrowers: { href: '/borrowers', label: 'Borrowers', icon: Users, openedBy: ['borrowers'] },
  check: { href: '/check', label: 'Check borrower', short: 'Check', icon: UserSearch, openedBy: ['checks'] },
  uploads: { href: '/uploads', label: 'Uploads', icon: Upload, openedBy: ['network'] },
  updates: { href: '/updates', label: 'Updates', icon: RefreshCw, openedBy: ['network'] },
  disputes: { href: '/disputes', label: 'Disputes', icon: MessageSquareWarning, openedBy: ['network'] },
  networkUpdates: {
    href: '/network-updates',
    label: 'Network updates',
    icon: Send,
    openedBy: ['network'],
    under: 'settings',
  },
  reports: { href: '/reports', label: 'Reports', icon: ChartColumn, openedBy: ['reports'] },
  settings: {
    href: '/settings',
    label: 'Settings',
    icon: Settings,
    openedBy: ['network', 'loan_settings', 'billing', 'record'], // An owner, who manages the users, has all of them.
  },
  users: { href: '/settings/users', label: 'Users and roles', icon: UserCog, openedBy: ['users'], under: 'settings' },
  whatWasDone: {
    href: '/settings/what-was-done',
    label: 'What was done',
    icon: History,
    openedBy: ['record'],
    under: 'settings',
  },
  // The two ways to make room for more users. M7 and M2.7 build them.
  plans: { href: '/settings/plans', label: 'Plans', icon: Wallet, openedBy: ['users'], under: 'settings' },
  branches: { href: '/settings/branches', label: 'Branches', icon: Building2, openedBy: ['users'], under: 'settings' },
  register: {
    href: '/register',
    label: 'Register a borrower',
    icon: UserPlus,
    openedBy: ['network'],
    under: 'borrowers',
  },
  notifications: { href: '/notifications', label: 'Notifications', icon: Bell, openedBy: 'everyone' },
  more: { href: '/more', label: 'More', icon: Settings, openedBy: 'everyone' },
} as const satisfies Record<string, Page>;

export type PageId = keyof typeof LIST;
export const PAGES: Readonly<Record<PageId, Page>> = LIST;

interface Menus {
  /** The sidebar of a desktop. */
  side: readonly PageId[];
  /** The bottom of a phone: the first four that the role opens, then More. */
  bar: readonly PageId[];
  /** "Your work" on the page More of a phone, without what the bar has already. */
  more: readonly PageId[];
}

const LOAN_MANAGEMENT: Menus = {
  side: [
    'home',
    'collections',
    'defaulters',
    'loans',
    'applications',
    'borrowers',
    'check',
    'uploads',
    'disputes',
    'reports',
    'settings',
  ],
  bar: ['home', 'collections', 'check', 'loans', 'borrowers'],
  more: ['defaulters', 'applications', 'borrowers', 'disputes', 'networkUpdates', 'reports', 'users', 'settings'],
};

function networkOnly(sends: 'uploads' | 'updates'): Menus {
  return {
    side: ['home', 'borrowers', 'loans', 'check', sends, 'disputes', 'settings'],
    bar: ['home', 'borrowers', 'check', 'loans'],
    more: [sends, 'disputes', 'users', 'settings'],
  };
}

/** A page that isn't in the plan has no feature that opens it: `access` is already within the plan. */
export function canOpen(me: Me, id: PageId): boolean {
  const page = PAGES[id];
  return opens(me.access, (me.plan === 'network-only' ? page.onNetworkOnly : undefined) ?? page.openedBy);
}

/** The menus of this person, with only the pages that they can open. */
export function menusFor(me: Me): Menus {
  const menus =
    me.plan === 'loan-management' ? LOAN_MANAGEMENT : networkOnly(me.updates === 'file' ? 'uploads' : 'updates');
  const mine = (ids: readonly PageId[]): PageId[] => ids.filter((id) => canOpen(me, id));
  const bar = mine(menus.bar).slice(0, 4);
  return { side: mine(menus.side), bar: [...bar, 'more'], more: mine(menus.more).filter((id) => !bar.includes(id)) };
}

/**
 * Where the arrow of this page leads on a phone. A page that has one there has no bottom bar, as Figma draws Defaulters,
 * Reports and the others under More, and Check borrower. Borrowers keeps the bar, with More marked.
 */
export function wayBack(me: Me, id: PageId): string | undefined {
  if (id === 'check' || id === 'register' || id === 'notifications') return firstPage(me).href;
  if (id === 'plans' || id === 'branches') return PAGES.users.href;
  if (id === 'whatWasDone') return PAGES.settings.href;
  return id === 'borrowers' || menusFor(me).bar.includes(id) ? undefined : PAGES.more.href;
}

/** The first page of this person, where they land after signing in. */
export function firstPage(me: Me): Page {
  return PAGES[menusFor(me).bar[0] ?? 'more'];
}

export function pageAt(href: string): PageId | undefined {
  return (Object.keys(PAGES) as PageId[]).find((id) => PAGES[id].href === href);
}
