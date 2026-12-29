import { Users } from 'lucide-react';
import type { ReactNode } from 'react';

import { Brand, Icon, Link, buttonClasses, cn } from '@credteller/ui';

import { PAGES } from './pages.ts';

const WIDTH = 'mx-auto w-full max-w-(--ct-layout-container-max)';

/** The header and the footer around a page of the website (Figma: Website and legal). */
export function SiteFrame({ current, children }: { current: string; children: ReactNode }): ReactNode {
  return (
    <div className="flex min-h-dvh flex-col bg-surface-card text-text-primary">
      <header className="border-b border-border-default px-4 py-3 lg:px-8 lg:py-5">
        <nav aria-label="Menu" className={cn(WIDTH, 'flex items-center gap-2 lg:gap-8')}>
          <Link href="/" className="mr-auto flex min-h-11 items-center rounded-sm">
            <Brand />
          </Link>
          {PAGES.filter((page) => page.in.includes('header')).map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              aria-current={href === current ? 'page' : undefined}
              className={cn(
                'ct-label-default hidden min-h-11 min-w-11 items-center justify-center rounded-sm lg:flex',
                href === current ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary',
              )}
            >
              {label}
            </Link>
          ))}
          <Link
            href="/borrowers"
            aria-label="For borrowers"
            aria-current={current === '/borrowers' ? 'page' : undefined}
            className="-mr-2 flex size-11 items-center justify-center rounded-full text-icon-default lg:hidden"
          >
            <Icon icon={Users} />
          </Link>
          <Link href="/sign-in" className={buttonClasses('secondary')}>
            Sign in
          </Link>
        </nav>
      </header>
      <main className="flex flex-1 flex-col px-4 py-8 lg:px-8 lg:py-16">
        <div className={cn(WIDTH, 'flex flex-col gap-4')}>{children}</div>
      </main>
      <footer className="bg-surface-subtle px-4 py-6 lg:px-8 lg:py-10">
        <div className={cn(WIDTH, 'flex flex-col gap-2')}>
          <p className="ct-body-default-medium">CredTeller by Loomatic Systems, Kampala, Uganda</p>
          {/* Each link is 44 px high. On one line that takes no more room than Figma draws; two lines stand further apart, so
              that a tap never opens the link of the other line. */}
          <div className="ct-caption-default -my-3.5 flex flex-wrap items-center gap-x-1 text-text-secondary">
            {PAGES.filter((page) => page.in.includes('footer')).map(({ href, label }) => (
              <span key={href} className="flex items-center gap-x-1">
                <Link
                  href={href}
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-sm hover:underline"
                >
                  {label}
                </Link>
                <span aria-hidden>·</span>
              </span>
            ))}
            <span>0800 555 000</span>
          </div>
          <p className="ct-caption-default text-text-secondary">
            CredTeller is a network for lenders. It is not a bank and does not lend money.
          </p>
        </div>
      </footer>
    </div>
  );
}
