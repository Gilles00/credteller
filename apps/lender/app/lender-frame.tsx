'use client';

import { Bell, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';

import { changes } from '@credteller/core/access';
import { wordsFor } from '@credteller/core/words';
import {
  BranchChip,
  DidNotLoad,
  Frame,
  Icon,
  Link,
  Loading,
  NotYourRole,
  SideCard,
  buttonClasses,
  type FrameProps,
} from '@credteller/ui';

import { useMe, type Me } from './me.ts';
import { PAGES, canOpen, firstPage, menusFor, wayBack, type PageId } from './pages.ts';

type Heading = Partial<Pick<FrameProps, 'title' | 'back' | 'heading' | 'detail' | 'action'>>;

export interface LenderFrameProps {
  /** The menu item that this page belongs to. */
  page: PageId;
  /** What stands around the page itself, once it is known who opens it, and only when their role does. */
  around?: (me: Me) => Heading;
  children: (me: Me) => ReactNode;
}

/**
 * The menus around a page of the lender app, for who is signed in. In place of a page that the role doesn't open, it says so.
 * Before the API said who it is, there is no menu and no name.
 */
export function LenderFrame({ page, around, children }: LenderFrameProps): ReactNode {
  const { me, error, refetch } = useMe();
  const router = useRouter();
  // Home is the dashboard. Who has none begins at the first page of their menu.
  const instead = me && page === 'home' && !canOpen(me, page) ? firstPage(me).href : undefined;
  useEffect(() => {
    if (instead) router.replace(instead);
  }, [instead, router]);

  if (me && !instead) {
    return (
      <Menus me={me} page={page} {...(canOpen(me, page) ? around?.(me) : undefined)}>
        {canOpen(me, page) ? children(me) : <NotForYou me={me} page={page} />}
      </Menus>
    );
  }
  const { label, short } = PAGES[page];
  const failed = error && error.failure.code !== 'NOT_SIGNED_IN'; // That one is on its way to the sign-in page.
  return (
    <Frame menu={[]} bar={[]} title={short ?? label} section={label} heading={label}>
      {failed ? <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad> : <Loading />}
    </Frame>
  );
}

interface MenusProps extends Heading {
  me: Me;
  page: PageId;
  children: ReactNode;
}

function Menus({ me, page, title, children, ...props }: MenusProps): ReactNode {
  const menus = menusFor(me);
  const { href, label, short, under } = PAGES[page];
  const section = PAGES[under ?? page];
  const back = canOpen(me, page) ? wayBack(me, page) : undefined;
  return (
    <Frame
      menu={[{ items: menus.side.map((id) => PAGES[id]) }]}
      bar={menus.bar.map((id) => ({ ...PAGES[id], label: PAGES[id].short ?? PAGES[id].label }))}
      current={section.href}
      barCurrent={menus.bar.includes(page) ? href : PAGES.more.href}
      back={back ? { href: back, label: 'Back' } : undefined}
      card={
        <SideCard title={me.name}>
          <span className="block">
            {[me.role, me.branches.map(({ name }) => name).join(', ')].filter(Boolean).join(' · ')}
          </span>
          <span className="block">{me.business}</span>
        </SideCard>
      }
      section={section.label}
      title={title ?? (back ? label : (short ?? label))}
      heading={label}
      phoneTools={page === 'home' && me.plan === 'loan-management' ? <HomeTools me={me} /> : null}
      tools={<Tools me={me} />}
      {...props}
    >
      {children}
    </Frame>
  );
}

function NotForYou({ me, page }: { me: Me; page: PageId }): ReactNode {
  const first = firstPage(me);
  return (
    <NotYourRole
      page={PAGES[page].label}
      role={me.role}
      ask={me.owner}
      action={
        <Link href={first.href} className={buttonClasses()}>
          Go to {first.label}
        </Link>
      }
    />
  );
}

/** Only for who works at more than one. */
function Branch({ me }: { me: Me }): ReactNode {
  const [first, second] = me.branches;
  return first && second ? <BranchChip branch={first.name} /> : null;
}

function HomeTools({ me }: { me: Me }): ReactNode {
  const button = 'flex size-11 shrink-0 items-center justify-center rounded-full text-icon-default';
  return (
    <>
      <Branch me={me} />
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
      <Branch me={me} />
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
