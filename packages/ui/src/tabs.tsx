'use client';

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from './cn.ts';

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

// The tabs pattern: one tab stops in the tab order, the arrow keys move between them, Home and End go to the ends, and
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
      <div
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="flex gap-6 overflow-x-auto border-b border-border-default"
      >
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
              className={cn(
                'ct-label-default -mb-px inline-flex min-h-11 items-center whitespace-nowrap border-b-2 transition-colors',
                open
                  ? 'border-border-brand text-text-primary'
                  : 'border-transparent text-text-muted hover:text-text-primary',
              )}
            >
              {tab.label}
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
