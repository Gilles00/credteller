'use client';

import { EllipsisVertical, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from './cn.ts';
import { Icon } from './icon.tsx';
import { IconButton } from './icon-button.tsx';

export interface MenuItem {
  label: string;
  icon?: LucideIcon | undefined;
  /** For something that can't be undone. */
  danger?: boolean | undefined;
  onSelect: () => void;
}

export interface MenuProps {
  /** Names the button and the menu for a screen reader: "More for Nakato Sarah". */
  label: string;
  items: readonly MenuItem[];
  icon?: LucideIcon | undefined;
}

// Not drawn in Figma: it takes the raised surface, the corners of a card and the rows of the side menu. The keyboard
// works as in every menu: the arrows, Home and End move, Enter chooses, Escape closes and gives the focus back.
export function Menu({ label, items, icon = EllipsisVertical }: MenuProps): ReactNode {
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  /** The row that has the focus; null while the menu is closed. */
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null;

  useEffect(() => {
    if (active !== null) rows.current[active]?.focus();
  }, [active]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent): void => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setActive(null);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
    };
  }, [open]);

  function close(): void {
    button.current?.focus();
    setActive(null);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const last = items.length - 1;
    if (active === null) {
      if (event.key === 'ArrowDown') setActive(0);
      else if (event.key === 'ArrowUp') setActive(last);
      else return;
    } else if (event.key === 'ArrowDown') setActive(active === last ? 0 : active + 1);
    else if (event.key === 'ArrowUp') setActive(active === 0 ? last : active - 1);
    else if (event.key === 'Home') setActive(0);
    else if (event.key === 'End') setActive(last);
    else if (event.key === 'Escape') close();
    else {
      // Tab goes on from the button, not from a row that is about to disappear.
      if (event.key === 'Tab') close();
      return;
    }
    event.preventDefault();
  }

  return (
    <div ref={root} onKeyDown={onKeyDown} className="relative inline-flex">
      <IconButton
        ref={button}
        icon={icon}
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          setActive(open ? null : 0);
        }}
      />
      {open ? (
        <div
          role="menu"
          id={menuId}
          aria-label={label}
          className="absolute top-full right-0 z-10 mt-1 flex w-max max-w-72 min-w-48 flex-col rounded-lg border border-border-default bg-surface-raised p-2 shadow-2"
        >
          {items.map((item, index) => (
            <button
              key={item.label}
              ref={(node) => {
                rows.current[index] = node;
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                close();
                item.onSelect();
              }}
              className={cn(
                'ct-body-default-medium flex min-h-11 items-center gap-3 rounded-sm px-3 text-left hover:bg-surface-subtle focus:bg-surface-subtle',
                item.danger ? 'text-status-error-text' : 'text-text-primary',
              )}
            >
              {item.icon ? (
                <Icon icon={item.icon} size={20} className={cn('shrink-0', !item.danger && 'text-icon-default')} />
              ) : null}
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
