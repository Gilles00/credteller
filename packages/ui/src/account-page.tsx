import { ChevronLeft } from 'lucide-react';
import type { ReactNode, SubmitEventHandler } from 'react';

import { Brand } from './brand.tsx';
import { Icon } from './icon.tsx';
import { IconButton } from './icon-button.tsx';

/** The look of a link in a line of text or on a line of its own. The target is 44 px high, and the line stays 20 px. */
export const LINK = 'ct-label-default -my-3 inline-flex min-h-11 items-center gap-1 rounded-sm text-text-link';

export interface AccountPageProps {
  title: string;
  /** The step before. Without one, a phone shows the brand at the top, and the title above the text. */
  back?: { label: string; onBack: () => void; onlyOnPhone?: boolean } | undefined;
  children: ReactNode;
  /** The main button: in a bar at the bottom of a phone, inside the card on a desktop. */
  action: ReactNode;
  /** One line for who is in the wrong place: "New to CredTeller? Create an account". */
  otherwise?: ReactNode;
  /** The main button sends the page. */
  onSubmit: SubmitEventHandler<HTMLFormElement>;
}

/** A step of signing up or in (Figma, Lender sign-up 1 to 3 and 15 to 19): a full screen on a phone, a card on a desktop. */
export function AccountPage({ title, back, children, action, otherwise, onSubmit }: AccountPageProps): ReactNode {
  return (
    <main className="flex min-h-dvh flex-col bg-surface-card text-text-primary lg:items-center lg:bg-surface-page lg:p-8">
      <div className="hidden self-start lg:block">
        <Brand />
      </div>
      <form
        noValidate
        onSubmit={onSubmit}
        className="flex flex-1 flex-col lg:my-auto lg:w-110 lg:flex-none lg:gap-4 lg:rounded-xl lg:border lg:border-border-default lg:bg-surface-card lg:p-8 lg:shadow-2"
      >
        {back ? (
          <>
            <div className="flex h-16 items-center gap-1 pr-4 pl-1 lg:hidden">
              <IconButton icon={ChevronLeft} label={back.label} size="small" onClick={back.onBack} />
              <h1 className="ct-heading-h4">{title}</h1>
            </div>
            {back.onlyOnPhone ? null : (
              <div className="hidden lg:flex">
                <button type="button" onClick={back.onBack} className={LINK}>
                  <Icon icon={ChevronLeft} size={16} />
                  {back.label}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="flex h-16 items-center border-b border-border-default px-4 lg:hidden">
            <Brand />
          </div>
        )}
        <div className="flex flex-1 flex-col gap-4 px-4 pt-6 pb-4 lg:p-0">
          <h1 className={back ? 'ct-heading-h2 max-lg:hidden' : 'ct-heading-h2'}>{title}</h1>
          {children}
          {otherwise ? <p className="ct-body-default text-text-secondary lg:hidden">{otherwise}</p> : null}
        </div>
        <div className="flex flex-col border-t border-border-default px-4 pt-4 pb-[calc(var(--ct-space-16)+env(safe-area-inset-bottom))] lg:border-0 lg:p-0">
          {action}
        </div>
        {otherwise ? (
          <p className="ct-body-default hidden text-center text-text-secondary lg:block">{otherwise}</p>
        ) : null}
      </form>
    </main>
  );
}
