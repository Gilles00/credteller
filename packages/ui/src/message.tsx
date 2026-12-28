'use client';

import { X } from 'lucide-react';
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { Icon } from './icon.tsx';

export interface MessageAction {
  label: string;
  onSelect: () => void;
}

/** Shows one line at the bottom of the screen, with at most one action: say('Repayment saved', { label: 'See receipt', … }). */
export type Say = (text: string, action?: MessageAction) => void;

const MessageContext = createContext<Say | null>(null);

export function useMessage(): Say {
  const say = use(MessageContext);
  if (!say) throw new Error('useMessage needs a MessageProvider around the page');
  return say;
}

const SHOWN_FOR = 6000;

// Not drawn in Figma: dark, as the chosen chip is, and above the bottom bar on a phone. Only for good news that may be
// missed: what went wrong is a Banner or a Dialog, which stays. A new message takes the place of the last one. It goes
// away by itself, except while someone points at it or has the focus in it, or when it has an action, because that can't be made to hurry.
export function MessageProvider({ children }: { children: ReactNode }): ReactNode {
  const [message, setMessage] = useState<{ id: number; text: string; action: MessageAction | undefined } | null>(null);
  const count = useRef(0);
  const [held, setHeld] = useState(false);

  const say = useCallback<Say>((text, action) => {
    count.current += 1;
    setMessage({ id: count.current, text, action });
  }, []);

  function close(): void {
    setMessage(null);
    setHeld(false);
  }

  useEffect(() => {
    if (!message || message.action || held) return;
    const timer = setTimeout(() => {
      setMessage(null);
    }, SHOWN_FOR);
    return () => {
      clearTimeout(timer);
    };
  }, [message, held]);

  return (
    <MessageContext value={say}>
      {children}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(var(--ct-layout-bottom-nav-height)+var(--ct-space-16)+env(safe-area-inset-bottom))] z-20 flex justify-center lg:bottom-8"
      >
        {message ? (
          <div
            onPointerEnter={() => {
              setHeld(true);
            }}
            onPointerLeave={() => {
              setHeld(false);
            }}
            onFocus={() => {
              setHeld(true);
            }}
            onBlur={() => {
              setHeld(false);
            }}
            className="pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-md bg-surface-inverse py-1 pr-1 pl-4 text-text-inverse shadow-3"
          >
            {/* A new element each time, so that the same words twice are read out twice. */}
            <span key={message.id} className="ct-body-default flex-1 py-3">
              {message.text}
            </span>
            {message.action ? (
              <button
                type="button"
                onClick={() => {
                  // First, because the action may have a message of its own.
                  close();
                  message.action?.onSelect();
                }}
                className="ct-label-default min-h-11 shrink-0 rounded-full px-3 text-icon-brand"
              >
                {message.action.label}
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Close message"
              onClick={close}
              className="flex size-11 shrink-0 items-center justify-center rounded-full"
            >
              <Icon icon={X} size={20} />
            </button>
          </div>
        ) : null}
      </div>
    </MessageContext>
  );
}
