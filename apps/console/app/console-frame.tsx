'use client';

import { LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';

import { TroubleBanner, useSignOut } from '@credteller/account';
import { wordsFor } from '@credteller/core/words';
import {
  Button,
  DidNotLoad,
  Frame,
  IconButton,
  Link,
  Loading,
  NotYourRole,
  SideCard,
  Tag,
  buttonClasses,
  type FrameProps,
} from '@credteller/ui';

import { useMe, type Me } from './me.ts';
import { MyAppNotice } from './my-app-notice.tsx';
import { PAGES, canOpen, menusFor, type PageId } from './pages.ts';

type Heading = Partial<Pick<FrameProps, 'title' | 'back' | 'heading' | 'detail' | 'tools' | 'action'>>;

export interface ConsoleFrameProps {
  /** The menu item that this page belongs to. */
  page: PageId;
  /** What stands around the page itself, once it is known who opens it, and only when their role does. */
  around?: (me: Me) => Heading;
  children: (me: Me) => ReactNode;
}

/**
 * The menus around a page of the console, for who is signed in. In place of a page that the role doesn't open, it says so.
 * Before the API said who it is, there is no menu and no name.
 */
export function ConsoleFrame({ page, around, children }: ConsoleFrameProps): ReactNode {
  const { me, error, refetch } = useMe();
  const router = useRouter();
  // The console opens at Overview. Who has none, such as a sales rep, begins at the first page of their menu.
  const instead = me && page === 'overview' && !canOpen(me, page) ? PAGES[menusFor(me).first].href : undefined;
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
  const { label } = PAGES[page];
  const failed = error && error.failure.code !== 'NOT_SIGNED_IN'; // That one is on its way to the sign-in page.
  return (
    <Frame menu={[]} bar={[]} title={label} section={label}>
      {failed ? <Failed code={error.failure.code} onRetry={refetch} /> : <Loading />}
    </Frame>
  );
}

/** Nobody knows who it is, but the session may be good. So who has to leave can end it. */
function Failed({ code, onRetry }: { code: Parameters<typeof wordsFor>[0]; onRetry: () => void }): ReactNode {
  const { busy, trouble, signOut } = useSignOut();
  return (
    <>
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      <DidNotLoad
        onRetry={onRetry}
        secondary={
          <Button variant="ghost" loading={busy} onClick={signOut}>
            Sign out
          </Button>
        }
      >
        {wordsFor(code).text}
      </DidNotLoad>
    </>
  );
}

// Where a main admin begins, and where they look after the staff.
const WITH_NOTICE: readonly PageId[] = ['overview', 'users'];

interface MenusProps extends Heading {
  me: Me;
  page: PageId;
  children: ReactNode;
}

function Menus({ me, page, title, children, ...props }: MenusProps): ReactNode {
  const { tag, side, bar, more } = menusFor(me);
  const { href, label } = PAGES[page];
  const { busy, trouble, signOut } = useSignOut();
  const back = props.back ?? (more.includes(page) ? { href: PAGES.more.href, label: 'Back' } : undefined);
  return (
    <Frame
      tag={<Tag>{tag}</Tag>}
      menu={side.map(({ items, ...group }) => ({ ...group, items: items.map((id) => PAGES[id]) }))}
      bar={bar.map((id) => ({ ...PAGES[id], label: PAGES[id].short ?? PAGES[id].label }))}
      current={href}
      card={
        <div className="flex flex-col gap-1">
          {tag === 'Sales' ? (
            <SideCard title={me.name}>{me.role}</SideCard>
          ) : (
            <SideCard title={`${me.name} · ${me.role}`}>NINs masked · views logged</SideCard>
          )}
          <Button variant="ghost" size="small" loading={busy} onClick={signOut}>
            Sign out
          </Button>
        </div>
      }
      section={label}
      title={title ?? label}
      phoneTools={
        // Not `disabled`, which takes the focus away.
        back ? null : (
          <IconButton icon={LogOut} label="Sign out" aria-disabled={busy} aria-busy={busy} onClick={signOut} />
        )
      }
      {...props}
      back={back}
    >
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      {me.is_main_admin && WITH_NOTICE.includes(page) ? <MyAppNotice me={me} /> : null}
      {children}
    </Frame>
  );
}

function NotForYou({ me, page }: { me: Me; page: PageId }): ReactNode {
  const first = PAGES[menusFor(me).first];
  return (
    <NotYourRole
      page={PAGES[page].label}
      role={me.role}
      ask={me.main_admin}
      action={
        <Link href={first.href} className={buttonClasses()}>
          Go to {first.label}
        </Link>
      }
    />
  );
}
