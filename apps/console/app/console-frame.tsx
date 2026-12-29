import type { ReactNode } from 'react';

import { Frame, Link, NotYourRole, SideCard, Tag, buttonClasses, type FrameProps } from '@credteller/ui';

import type { Me } from './me.ts';
import { canOpen, menusFor, type Page } from './pages.ts';

export interface ConsoleFrameProps extends Partial<
  Pick<FrameProps, 'title' | 'back' | 'heading' | 'detail' | 'tools'>
> {
  me: Me;
  /** The menu item that this page belongs to. */
  page: Page;
  children: ReactNode;
}

/** The menus around a page of the console. In place of a page that the role doesn't open, it says so. */
export function ConsoleFrame({ me, page, title, children, ...props }: ConsoleFrameProps): ReactNode {
  const { tag, side, bar, more, first } = menusFor(me);
  return (
    <Frame
      tag={<Tag>{tag}</Tag>}
      menu={side}
      bar={bar.map((item) => ({ ...item, label: item.short ?? item.label }))}
      current={page.href}
      back={more.includes(page) ? { href: '/more', label: 'Back' } : undefined}
      card={
        <SideCard title={`${me.name} · ${me.role}`}>
          {tag === 'Sales' ? me.towns.join(', ') : 'NINs masked · views logged'}
        </SideCard>
      }
      section={page.label}
      title={title ?? page.label}
      {...props}
    >
      {canOpen(me, page) ? (
        children
      ) : (
        <NotYourRole
          page={page.label}
          role={me.role}
          ask={me.mainAdmin}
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
