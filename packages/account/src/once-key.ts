'use client';

import { useRef } from 'react';

/**
 * The Idempotency-Key for what is sent. The same content gets the same key until it worked, so that a second try after a lost
 * answer does it once. Say `worked` then: the same content after that is a new wish.
 */
export function useOnceKey(): { keyFor: (content: unknown) => string; worked: () => void } {
  const last = useRef<{ text: string; key: string }>(undefined);
  return {
    keyFor: (content) => {
      const text = JSON.stringify(content);
      if (last.current?.text !== text) last.current = { text, key: crypto.randomUUID() };
      return last.current.key;
    },
    worked: () => {
      last.current = undefined;
    },
  };
}
