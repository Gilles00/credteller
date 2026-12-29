'use client';

import { CircleAlert, Lock, type LucideIcon } from 'lucide-react';
import type { SubmitEventHandler, ReactNode } from 'react';

import { Banner } from './banner.tsx';
import { Button } from './button.tsx';
import { cn } from './cn.ts';
import { Dialog } from './dialog.tsx';
import { Icon } from './icon.tsx';
import { List, type ListProps } from './list.tsx';

// The nine patterns of Figma's *Flow · Empty, loading and error screens* (docs/mvp-spec/12-design-foundations.md §6b).
// Each has one symbol, one short title, one line of plain words and at most two buttons.

export interface StateProps {
  icon: LucideIcon;
  title: string;
  /** One line of plain words. */
  children: ReactNode;
  /** One or two buttons, the main one first. */
  actions?: ReactNode;
  /** One small line under the buttons. */
  note?: string | undefined;
  className?: string | undefined;
}

/** An empty list, and the base of the other patterns that take the place of a page's content. */
export function EmptyList({ icon, title, children, actions, note, className = 'pt-22.5' }: StateProps): ReactNode {
  return (
    <div className={cn('flex flex-col gap-4 lg:gap-6', className)}>
      <div className="flex flex-col items-center gap-4 pb-2 text-center">
        <span className="flex size-18 items-center justify-center rounded-full bg-surface-brand-subtle">
          <Icon icon={icon} size={32} className="text-icon-default" />
        </span>
        <h2 className="ct-heading-h3 text-text-primary">{title}</h2>
        <p className="ct-body-default text-text-secondary">{children}</p>
      </div>
      {actions ? (
        <div className="flex flex-wrap justify-center gap-3 *:flex-1 *:px-3 lg:*:flex-none lg:*:px-6">{actions}</div>
      ) : null}
      {note ? <p className="ct-caption-default text-text-secondary lg:text-center">{note}</p> : null}
    </div>
  );
}

export interface FirstDayProps extends Omit<StateProps, 'note' | 'className'> {
  /** What to do next, each a link. */
  steps: ListProps['items'];
}

export function FirstDay({ steps, ...state }: FirstDayProps): ReactNode {
  return (
    <div className="flex flex-col gap-4 lg:gap-6">
      <EmptyList {...state} className="pt-8" />
      <List label="What to do next" items={steps} />
    </div>
  );
}

const SHAPE = 'rounded-sm bg-surface-subtle lg:bg-border-default';

export function Loading({ rows = 5 }: { rows?: number }): ReactNode {
  return (
    <div role="status" className="flex flex-col gap-4 lg:gap-6">
      <span className="sr-only">Loading</span>
      <div className="flex flex-col gap-3">
        <div className={cn(SHAPE, 'h-12 lg:w-90')} />
        <div className={cn(SHAPE, 'h-9 w-55')} />
      </div>
      <div className="flex flex-col gap-3">
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} className={cn(SHAPE, 'h-16')} />
        ))}
      </div>
    </div>
  );
}

export interface DidNotLoadProps {
  onRetry: () => void;
  /** Says more than "Check your internet.", such as what is safe on this phone. */
  children?: ReactNode;
  /** A second button, such as "Open what is saved". */
  secondary?: ReactNode;
  /** The number of our helpdesk and the short code that helps it. */
  help?: { phone: string; code: string } | undefined;
}

export function DidNotLoad({ onRetry, children, secondary, help }: DidNotLoadProps): ReactNode {
  return (
    <div role="alert">
      <EmptyList
        icon={CircleAlert}
        title="We couldn't load this page"
        actions={
          <>
            <Button onClick={onRetry}>Try again</Button>
            {secondary}
          </>
        }
        note={help ? `If it happens again, call ${help.phone} and say ${help.code}.` : undefined}
      >
        {children ?? 'Check your internet.'}
      </EmptyList>
    </div>
  );
}

export interface NotYourRoleProps {
  /** The page as the menu calls it: "Reports". */
  page: string;
  /** The user's own role: "Cashier". */
  role: string;
  /** Who can change it: "Brian Kato". */
  ask: string;
  /** The way to a page that this role does open. */
  action: ReactNode;
}

export function NotYourRole({ page, role, ask, action }: NotYourRoleProps): ReactNode {
  return (
    <EmptyList icon={Lock} title={`You can't open ${page}`} actions={action}>
      Your role is {role}. Ask {ask} if you need it.
    </EmptyList>
  );
}

export interface NotSavedProps {
  open: boolean;
  onRetry: () => void;
  /** Back to the form, with everything still in it. */
  onClose: () => void;
  /** While it is being sent again. */
  busy?: boolean | undefined;
  code?: string | undefined;
}

export function NotSaved({ open, onRetry, onClose, busy = false, code }: NotSavedProps): ReactNode {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      busy={busy}
      title="It wasn't saved"
      primary={
        <Button onClick={onRetry} loading={busy}>
          Try again
        </Button>
      }
      secondary={
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Go back to the form
        </Button>
      }
    >
      <Banner tone="error" title="Something went wrong on our side">
        What you typed is still here.
      </Banner>
      {code ? <p className="ct-caption-default text-text-muted">Say {code} if you call us.</p> : null}
    </Dialog>
  );
}

export interface CardPageProps {
  title: string;
  children: ReactNode;
  /** The main button: in a bar at the bottom of a phone, inside the card on a desktop. */
  action: ReactNode;
  /** The way back, at the left of the title on a phone. */
  back?: ReactNode;
  /** The small links under the card on a desktop. */
  footer?: ReactNode;
  /** Makes the page a form that the main button sends. */
  onSubmit?: SubmitEventHandler<HTMLFormElement> | undefined;
}

/** A page of its own, without the menus: a full screen on a phone, one card in the middle on a desktop. */
export function CardPage({ title, children, action, back, footer, onSubmit }: CardPageProps): ReactNode {
  const inside = (
    <>
      <div className={cn('flex h-16 items-center gap-1 pr-4 lg:hidden', back ? 'pl-1' : 'pl-4')}>
        {back}
        <h1 className="ct-heading-h4">{title}</h1>
      </div>
      <h1 className="ct-heading-h2 max-lg:hidden">{title}</h1>
      <div className="flex flex-1 flex-col gap-4 px-4 pt-2 pb-6 lg:p-0">{children}</div>
      <div className="flex flex-col gap-2 border-t border-border-default px-4 pt-4 pb-[calc(var(--ct-space-16)+env(safe-area-inset-bottom))] lg:border-0 lg:p-0">
        {action}
      </div>
    </>
  );
  const card =
    'flex flex-1 flex-col lg:my-auto lg:w-110 lg:flex-none lg:gap-4 lg:rounded-xl lg:border lg:border-border-default lg:bg-surface-card lg:p-8';
  return (
    <main className="flex min-h-dvh flex-col bg-surface-card text-text-primary lg:items-center lg:bg-surface-page lg:p-8">
      <div className="hidden items-center gap-2 self-start lg:flex">
        <span
          aria-hidden
          className="ct-label-default flex size-8 items-center justify-center rounded-sm bg-surface-brand text-text-on-brand"
        >
          C
        </span>
        <span className="ct-heading-h4">CredTeller</span>
      </div>
      {onSubmit ? (
        <form onSubmit={onSubmit} className={card}>
          {inside}
        </form>
      ) : (
        <div className={card}>{inside}</div>
      )}
      {footer ? <div className="ct-caption-default hidden text-text-secondary lg:block">{footer}</div> : null}
    </main>
  );
}

export interface SignedOutProps extends Pick<CardPageProps, 'back' | 'footer'> {
  /** How long without use: "12 hours". */
  after: string;
  /** What waits on this phone: "2 repayments saved on this phone are sent after you sign in." */
  kept?: string | undefined;
  /** The field to sign in with. */
  children: ReactNode;
  onSubmit: SubmitEventHandler<HTMLFormElement>;
  /** While it is being sent, so that a second tap does nothing. */
  busy?: boolean | undefined;
}

export function SignedOut({ after, kept, children, busy = false, ...page }: SignedOutProps): ReactNode {
  return (
    <CardPage
      title="You were signed out"
      action={
        <Button type="submit" loading={busy}>
          Continue
        </Button>
      }
      {...page}
    >
      <p className="ct-body-default text-text-secondary">For safety, we sign you out after {after} without use.</p>
      {kept ? (
        <Banner tone="success" title="Nothing is lost">
          {kept}
        </Banner>
      ) : null}
      {children}
    </CardPage>
  );
}

export interface BeingUpdatedProps extends Pick<CardPageProps, 'back' | 'footer'> {
  /** When it is back: "2:00". */
  until: string;
  /** How long it takes: "30 minutes". */
  takes: string;
  /** "Sunday 27 December, 1:30 to 2:00" */
  planned?: string | undefined;
  /** Only where work goes on without internet. */
  canRecord?: boolean | undefined;
  onRetry: () => void;
}

export function BeingUpdated({
  until,
  takes,
  planned,
  canRecord = false,
  onRetry,
  ...page
}: BeingUpdatedProps): ReactNode {
  return (
    <CardPage title={`Back at ${until}`} action={<Button onClick={onRetry}>Try again</Button>} {...page}>
      <p className="ct-body-default text-text-secondary">We are updating CredTeller. It takes about {takes}.</p>
      {canRecord ? (
        <Banner title="You can go on recording">Repayments are saved on your phone and sent when we are back.</Banner>
      ) : null}
      {planned ? <p className="ct-caption-default text-text-muted">Planned for {planned}.</p> : null}
    </CardPage>
  );
}
