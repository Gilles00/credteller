'use client';

import { X } from 'lucide-react';
import { useId, useLayoutEffect, useRef, type MouseEvent, type PointerEvent, type ReactNode } from 'react';

import { Icon } from './icon.tsx';

export interface DialogProps {
  open: boolean;
  /** Asked for by Escape, the phone's back gesture and a tap beside the pop-up. The screen then sets `open` to false. */
  onClose: () => void;
  title: string;
  children?: ReactNode;
  /** The main button, first on a phone and at the right on a desktop. */
  primary: ReactNode;
  secondary?: ReactNode;
  /** While something is being saved, nothing closes the pop-up. */
  busy?: boolean | undefined;
  /** For a pop-up in which neither button only closes it: a cross beside the title. */
  cross?: boolean | undefined;
}

// Figma's pop-up (States 6): a sheet from the bottom on a phone, a dialog in the middle from 1024 px. It is the browser's
// own dialog, which keeps the focus inside, makes the page behind it unreachable, and gives the focus back at the end.
const SHEET =
  'fixed inset-x-0 top-auto bottom-0 mx-auto max-h-11/12 w-full max-w-xl overflow-y-auto overscroll-contain ' +
  'rounded-t-2xl bg-surface-raised px-4 pt-3 pb-[calc(var(--ct-space-24)+env(safe-area-inset-bottom))] ' +
  'text-text-primary backdrop:bg-surface-inverse/50 open:flex open:flex-col open:gap-3';
const CENTRED = 'lg:inset-0 lg:m-auto lg:h-fit lg:w-130 lg:rounded-xl lg:p-6 lg:shadow-3 lg:open:gap-4';

export function Dialog({
  open,
  onClose,
  title,
  children,
  primary,
  secondary,
  busy = false,
  cross,
}: DialogProps): ReactNode {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedBeside = useRef(false);

  // Before the browser paints, and undone before the element leaves the page, so that the focus always goes back.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    element.showModal();
    return () => {
      element.close();
    };
  }, [open]);

  function askToClose(): void {
    if (!busy) onClose();
  }

  // A tap on the dark page behind counts as a tap on the dialog itself, outside its edges.
  function isBeside(event: MouseEvent<HTMLDialogElement>): boolean {
    if (event.target !== event.currentTarget) return false;
    const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    return x < left || x > right || y < top || y > bottom;
  }

  // Both the press and the release: someone who selects text in a field may let go beside the pop-up.
  function onPointerDown(event: PointerEvent<HTMLDialogElement>): void {
    pressedBeside.current = isBeside(event);
  }

  function onClick(event: MouseEvent<HTMLDialogElement>): void {
    if (pressedBeside.current && isBeside(event)) askToClose();
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-busy={busy || undefined}
      onPointerDown={onPointerDown}
      onClick={onClick}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        askToClose();
      }}
      onClose={(event) => {
        // A browser may close it without asking, after some Escapes. The screen decides, so it is opened again first: one that
        // stays, such as with codes to write down, would otherwise be gone for good.
        if (event.target !== event.currentTarget || !open || event.currentTarget.open) return;
        event.currentTarget.showModal();
        for (const other of document.querySelectorAll<HTMLDialogElement>('dialog:modal')) {
          // One that stands later on the page was on top of this one, and is again.
          if (!(event.currentTarget.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
          other.close();
          other.showModal();
        }
        askToClose();
      }}
      className={`${SHEET} ${CENTRED}`}
    >
      {open ? (
        <>
          <span aria-hidden className="mx-auto h-1 w-10 shrink-0 rounded-full bg-border-strong lg:hidden" />
          <div className="flex items-center justify-between gap-3">
            <h2 id={titleId} className="ct-heading-h3">
              {title}
            </h2>
            {cross ? (
              <button
                type="button"
                aria-label="Close"
                aria-disabled={busy || undefined}
                onClick={askToClose}
                className="-my-2 -mr-3 flex size-11 shrink-0 items-center justify-center rounded-full"
              >
                <Icon icon={X} size={20} className="text-icon-default" />
              </button>
            ) : null}
          </div>
          {children}
          <div className="flex flex-col gap-3 lg:flex-row-reverse">
            {primary}
            {secondary}
          </div>
        </>
      ) : null}
    </dialog>
  );
}
