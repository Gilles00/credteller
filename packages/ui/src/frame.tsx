import { ChevronDown, ChevronLeft, MapPin, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Brand } from './brand.tsx';
import { cn } from './cn.ts';
import { Icon } from './icon.tsx';
import { Link } from './link.tsx';
import type { TagTone } from './tag.tsx';

// Figma's app shell (docs/mvp-spec/12-design-foundations.md §6): a sidebar and a top bar from 1024 px, a header and a
// bottom bar below it. Between 768 and 1024 px the phone layout stands in a centred column. Each page puts itself in the
// frame and says which menu item it belongs to, so the menus need no script of their own.

export interface MenuLink {
  href: string;
  label: string;
  icon: LucideIcon;
}

export interface MenuGroup {
  /** Only when there is more than one group. */
  title?: string | undefined;
  items: readonly MenuLink[];
}

export interface FrameProps {
  /** Beside the name in the sidebar: "Admin". */
  tag?: ReactNode;
  menu: readonly MenuGroup[];
  /** At most five, for the bottom of a phone. */
  bar: readonly MenuLink[];
  /** The address of the menu item that this page belongs to. */
  current?: string | undefined;
  /** The same for the bottom bar, when it is another one there: More. */
  barCurrent?: string | undefined;
  /** At the bottom of the sidebar: a `SideCard`. */
  card?: ReactNode;
  /** The title on a phone: "Home", "LN-0143". */
  title: string;
  /** The way back on a phone. A page with one has no bottom bar: its own buttons go there. */
  back?: { href: string; label: string } | undefined;
  /** The title in the top bar of a desktop, as the menu calls it. */
  section: string;
  /** The title above the content on a desktop: "Good morning, Brian". */
  heading?: string | undefined;
  /** One quiet line under it. */
  detail?: string | undefined;
  /** At the right of the header on a phone: the branch, search, the bell. */
  phoneTools?: ReactNode;
  /** At the right of the top bar on a desktop: the branch and the main buttons. */
  tools?: ReactNode;
  /** The main button of the page: beside the title on a desktop, and in a bar at the bottom of a phone. */
  action?: ReactNode;
  children: ReactNode;
}

export function Frame(props: FrameProps): ReactNode {
  const { tag, menu, bar, current, barCurrent = current, card, title, back, section, heading = title, detail } = props;
  return (
    <div className="flex min-h-dvh flex-col bg-surface-card text-text-primary md:max-lg:mx-auto md:max-lg:max-w-160 lg:flex-row lg:bg-surface-page">
      <Sidebar tag={tag} menu={menu} current={current} card={card} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header>
          <div className={cn('flex h-16 items-center pr-4 lg:hidden', back ? 'gap-1 pl-1' : 'justify-between pl-4')}>
            {back ? (
              <Link
                href={back.href}
                aria-label={back.label}
                className="flex size-11 shrink-0 items-center justify-center rounded-full text-icon-default"
              >
                <Icon icon={ChevronLeft} />
              </Link>
            ) : null}
            <h1 className={cn(props.phoneTools ? 'shrink-0' : 'truncate', back ? 'ct-heading-h4' : 'ct-heading-h2')}>
              {title}
            </h1>
            {props.phoneTools ? <div className="flex min-w-0 items-center gap-1">{props.phoneTools}</div> : null}
          </div>
          <div className="hidden h-16 items-center justify-between border-b border-border-default bg-surface-card px-8 lg:flex">
            <p className="ct-heading-h3">{section}</p>
            {props.tools ? <div className="flex items-center gap-3">{props.tools}</div> : null}
          </div>
        </header>
        <main className="flex w-full max-w-(--ct-layout-container-max) flex-1 flex-col gap-4 px-4 pt-2 pb-6 lg:gap-6 lg:p-8">
          <div className="hidden items-center justify-between gap-4 lg:flex">
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="ct-heading-h2">{heading}</h1>
              {detail ? <p className="ct-body-default text-text-secondary">{detail}</p> : null}
            </div>
            {props.action}
          </div>
          {props.children}
        </main>
        {props.action ? (
          <footer className="sticky bottom-0 flex flex-col border-t border-border-default bg-surface-card px-4 pt-4 pb-[calc(var(--ct-space-16)+env(safe-area-inset-bottom))] lg:hidden">
            {props.action}
          </footer>
        ) : null}
        {back || bar.length === 0 ? null : <BottomBar items={bar} current={barCurrent} />}
      </div>
    </div>
  );
}

function Sidebar({ tag, menu, current, card }: Pick<FrameProps, 'tag' | 'menu' | 'current' | 'card'>): ReactNode {
  return (
    <nav
      aria-label="Menu"
      className="sticky top-0 hidden h-dvh w-(--ct-layout-sidebar-width) shrink-0 flex-col gap-1 overflow-y-auto border-r border-border-default bg-surface-card px-4 py-6 lg:flex"
    >
      <div className="px-2 pb-6">
        <Brand tag={tag} />
      </div>
      {menu.map(({ title, items }) => (
        <div key={title ?? ''}>
          {title ? <p className="ct-caption-medium px-3 pt-3 pb-1 text-text-secondary">{title}</p> : null}
          <ul aria-label={title} className="flex flex-col gap-1">
            {items.map(({ href, label, icon }) => (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={href === current ? 'page' : undefined}
                  className={cn(
                    'flex min-h-11 items-center gap-3 rounded-sm px-3',
                    href === current
                      ? 'ct-body-default-semibold bg-surface-brand-subtle text-text-primary'
                      : 'ct-body-default-medium text-text-secondary hover:bg-surface-subtle',
                  )}
                >
                  <Icon icon={icon} size={20} className="shrink-0 text-icon-default" />
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {card ? <div className="mt-auto pt-6">{card}</div> : null}
    </nav>
  );
}

function BottomBar({ items, current }: { items: readonly MenuLink[]; current: string | undefined }): ReactNode {
  return (
    <nav
      aria-label="Menu"
      className="sticky bottom-0 border-t border-border-default bg-surface-card px-2 pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="flex justify-between">
        {items.map(({ href, label, icon }) => (
          <li key={href} className="w-18 min-w-0">
            <Link
              href={href}
              aria-current={href === current ? 'page' : undefined}
              className={cn(
                'flex h-16 flex-col items-center justify-center gap-1 rounded-sm whitespace-nowrap',
                href === current
                  ? 'ct-label-small tracking-normal text-text-brand'
                  : 'ct-caption-medium text-text-muted',
              )}
            >
              <Icon icon={icon} className="shrink-0 text-icon-default" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const CARD: Record<Extract<TagTone, 'neutral' | 'success' | 'warning' | 'error'>, string> = {
  neutral: 'bg-surface-subtle text-text-primary',
  success: 'bg-status-success-surface text-status-success-text',
  warning: 'bg-status-warning-surface text-status-warning-text',
  error: 'bg-status-error-surface text-status-error-text',
};

export interface SideCardProps {
  tone?: keyof typeof CARD;
  title: string;
  children: ReactNode;
}

/** How up to date the records are, or who is signed in. */
export function SideCard({ tone = 'neutral', title, children }: SideCardProps): ReactNode {
  return (
    <div className={cn('flex flex-col gap-0.5 rounded-lg p-3', CARD[tone])}>
      <p className="ct-caption-medium">{title}</p>
      <p className="ct-caption-default text-text-secondary">{children}</p>
    </div>
  );
}

/** Which branch the page is about. It only shows it: choosing another one comes with M2.7. */
export function BranchChip({ branch }: { branch: string }): ReactNode {
  return (
    <span className="ct-body-default-medium flex min-h-11 min-w-0 items-center gap-1.5 rounded-full border border-border-strong px-3.5 whitespace-nowrap">
      <Icon icon={MapPin} size={16} className="shrink-0 text-icon-default" />
      <span className="sr-only">Branch:</span>
      <span className="truncate">{branch}</span>
      <Icon icon={ChevronDown} size={16} className="shrink-0 text-icon-default" />
    </span>
  );
}
