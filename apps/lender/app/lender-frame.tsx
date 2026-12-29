import { Bell, Search } from 'lucide-react';
import type { ReactNode } from 'react';

import { changes } from '@credteller/core/access';
import { BranchChip, Frame, Icon, Link, NotYourRole, SideCard, buttonClasses, type FrameProps } from '@credteller/ui';

import type { Me } from './me.ts';
import { PAGES, canOpen, firstPage, menusFor, wayBack, type PageId } from './pages.ts';

export interface LenderFrameProps extends Partial<Pick<FrameProps, 'title' | 'back' | 'heading' | 'detail'>> {
  me: Me;
  /** The menu item that this page belongs to. */
  page: PageId;
  children: ReactNode;
}

/** The menus around a page of the lender app. In place of a page that the role doesn't open, it says so. */
export function LenderFrame({ me, page, title, children, ...props }: LenderFrameProps): ReactNode {
  const menus = menusFor(me);
  const { href, label, short, under } = PAGES[page];
  const section = PAGES[under ?? page];
  const allowed = canOpen(me, page);
  const first = firstPage(me);
  const back = allowed ? wayBack(me, page) : undefined;
  // Who can keep the records up to date sees how they are; the others see who is signed in.
  const card = canOpen(me, 'disputes') ? (
    <SideCard tone={me.records.tone} title={me.records.title}>
      {me.records.detail}
    </SideCard>
  ) : (
    <SideCard title={me.name}>
      {me.role} · {me.branches.join(', ')}
    </SideCard>
  );
  return (
    <Frame
      menu={[{ items: menus.side.map((id) => PAGES[id]) }]}
      bar={menus.bar.map((id) => ({ ...PAGES[id], label: PAGES[id].short ?? PAGES[id].label }))}
      current={section.href}
      barCurrent={menus.bar.includes(page) ? href : PAGES.more.href}
      back={back ? { href: back, label: 'Back' } : undefined}
      card={card}
      section={section.label}
      title={title ?? (back ? label : (short ?? label))}
      heading={label}
      phoneTools={page === 'home' && me.plan === 'loan-management' ? <HomeTools me={me} /> : null}
      tools={<Tools me={me} />}
      {...props}
    >
      {allowed ? (
        children
      ) : (
        <NotYourRole
          page={label}
          role={me.role}
          ask={me.owner}
          action={
            <Link href={first.href} className={buttonClasses()}>
              Go to {first.label}
            </Link>
          }
        />
      )}
    </Frame>
  );
}

function HomeTools({ me }: { me: Me }): ReactNode {
  const button = 'flex size-11 shrink-0 items-center justify-center rounded-full text-icon-default';
  return (
    <>
      {me.branches.length > 1 ? <BranchChip branch={me.branches[0]} /> : null}
      {canOpen(me, 'borrowers') ? (
        <Link href={PAGES.borrowers.href} aria-label="Search borrowers" className={button}>
          <Icon icon={Search} />
        </Link>
      ) : null}
      <Link href={PAGES.notifications.href} aria-label="Notifications" className={button}>
        <Icon icon={Bell} />
      </Link>
    </>
  );
}

function Tools({ me }: { me: Me }): ReactNode {
  const typed = me.plan === 'network-only' && me.updates === 'typed';
  return (
    <>
      {me.branches.length > 1 ? <BranchChip branch={me.branches[0]} /> : null}
      {changes(me.access, 'network') ? (
        <Link href={typed ? PAGES.register.href : PAGES.uploads.href} className={buttonClasses('secondary')}>
          {typed ? 'Register a borrower' : 'Upload loans'}
        </Link>
      ) : null}
      {canOpen(me, 'check') ? (
        <Link href={PAGES.check.href} className={buttonClasses()}>
          Check borrower
        </Link>
      ) : null}
    </>
  );
}
