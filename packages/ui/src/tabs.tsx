'use client';

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from './cn.ts';
import { Link } from './link.tsx';

export interface Tab {
  id: string;
  label: string;
  content: ReactNode;
}

export interface TabsProps {
  /** Names the set of tabs for a screen reader: "Loan sections". */
  label: string;
  tabs: readonly Tab[];
  /** The tab that opens first; the first tab when it isn't given. */
  defaultTab?: string | undefined;
  className?: string | undefined;
}

export function Chip({ open, children }: { open: boolean; children: ReactNode }): ReactNode {
  return (
    <span
      className={cn(
        'ct-body-default-medium whitespace-nowrap rounded-full border px-4 py-2',
        open ? 'border-surface-inverse bg-surface-inverse text-text-inverse' : 'border-border-strong text-text-primary',
      )}
    >
      {children}
    </span>
  );
}

export interface TabLinksProps {
  /** Names them for a screen reader: "Users and roles". */
  label: string;
  links: readonly { href: string; label: string }[];
  /** The address of the open one. */
  current: string;
}

/** The same chips for tabs that are pages, each with an address and a main button of its own (Users and roles 1 and 9). */
export function TabLinks({ label, links, current }: TabLinksProps): ReactNode {
  return (
    <nav aria-label={label} className="-m-1 flex gap-2 overflow-x-auto p-1">
      {links.map(({ href, label: name }) => (
        <Link
          key={href}
          href={href}
          aria-current={href === current ? 'page' : undefined}
          className="flex min-h-11 shrink-0 items-center rounded-full"
        >
          <Chip open={href === current}>{name}</Chip>
        </Link>
      ))}
    </nav>
  );
}

// Figma's chips (Loan book, step 1): the open one is dark, the others have a thin border. The chip is 38 px tall inside a
// 44 px button. For a screen reader they are tabs: one tab stops in the tab order, the arrow keys move between them, Home and End go to the ends, and
// only the open tab's panel is shown.
export function Tabs({ label, tabs, defaultTab, className }: TabsProps): ReactNode {
  const base = useId();
  const [selected, setSelected] = useState(defaultTab ?? tabs[0]?.id ?? '');
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const active = tabs.find((tab) => tab.id === selected) ?? tabs[0];

  function move(to: string): void {
    setSelected(to);
    buttons.current.get(to)?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const index = tabs.findIndex((tab) => tab.id === active?.id);
    if (index < 0) return;
    let next: number;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    const target = tabs[next];
    if (target) move(target.id);
  }

  return (
    <div className={cn('flex flex-col', className)}>
      <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="-m-1 flex gap-2 overflow-x-auto p-1">
        {tabs.map((tab) => {
          const open = tab.id === active?.id;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                if (node) buttons.current.set(tab.id, node);
                else buttons.current.delete(tab.id);
              }}
              type="button"
              role="tab"
              id={`${base}-${tab.id}-tab`}
              aria-selected={open}
              aria-controls={`${base}-${tab.id}-panel`}
              tabIndex={open ? 0 : -1}
              onClick={() => {
                setSelected(tab.id);
              }}
              className="flex min-h-11 shrink-0 items-center rounded-full"
            >
              <Chip open={open}>{tab.label}</Chip>
            </button>
          );
        })}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${base}-${tab.id}-panel`}
          aria-labelledby={`${base}-${tab.id}-tab`}
          hidden={tab.id !== active?.id}
          tabIndex={0}
          className="pt-4"
        >
          {tab.id === active?.id ? tab.content : null}
        </div>
      ))}
    </div>
  );
}
