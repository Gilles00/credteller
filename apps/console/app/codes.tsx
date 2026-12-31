'use client';

import { ShieldCheck } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { Checkbox, Note } from '@credteller/ui';

export interface Written {
  written: boolean;
  /** They wanted to go on without. */
  notWritten: boolean;
  tick: (written: boolean) => void;
  /** Says that they aren't written down yet, if they aren't. */
  refuse: () => void;
  /** They are written down, and the page behind them stays: takes the extra step in the browser's history away again. */
  finish: () => void;
}

/**
 * Codes for a lost phone, for as long as they are on the page. Only their hashes are kept, so nobody can show them again: the
 * browser asks before it closes or loads anew, and the way back leads here again.
 */
export function useWritten(): Written {
  const [written, setWritten] = useState(false);
  const [notWritten, setNotWritten] = useState(false);
  const leaves = useRef(false);
  const extra = useRef(false);
  useEffect(() => {
    leaves.current = written;
  }, [written]);
  // Before the codes can be seen, so that no tap on Back comes first.
  useLayoutEffect(() => {
    // This page stands twice in the browser's history. Who goes back further than that at once is asked by the browser at the
    // first sign-in, because the pages before it are loaded anew: their links to signing in are plain ones. Safari on an
    // iPhone doesn't ask, and neither does anything inside the console. The codes are gone then, and because nobody said that
    // they have them, the console asks to make new ones.
    const ask = (event: BeforeUnloadEvent): void => {
      if (!leaves.current) event.preventDefault();
    };
    const back = (): void => {
      if (leaves.current) {
        extra.current = false;
        return;
      }
      window.history.pushState(null, '');
      setNotWritten(true);
    };
    window.history.pushState(null, '');
    extra.current = true;
    window.addEventListener('beforeunload', ask);
    window.addEventListener('popstate', back);
    return () => {
      window.removeEventListener('beforeunload', ask);
      window.removeEventListener('popstate', back);
    };
  }, []);
  return {
    written,
    notWritten,
    tick: (now) => {
      setWritten(now);
      setNotWritten(false);
    },
    refuse: () => {
      setNotWritten(!written);
    },
    finish: () => {
      if (extra.current) window.history.back();
      extra.current = false;
    },
  };
}

/** The codes, and the box to tick once they are on paper. */
export function CodesToWrite({
  codes,
  busy,
  written: { written, notWritten, tick },
}: {
  codes: readonly string[];
  busy: boolean;
  written: Written;
}): ReactNode {
  const whyId = useId();
  return (
    <>
      <ol
        translate="no"
        className="ct-body-medium ct-tabular flex flex-col gap-2 rounded-lg border border-border-default p-4 text-text-primary"
      >
        {codes.map((one) => (
          <li key={one}>{one}</li>
        ))}
      </ol>
      <div className="flex flex-col items-start">
        <Checkbox
          label="I have written them down"
          checked={written}
          disabled={busy}
          onChange={(event) => {
            tick(event.target.checked);
          }}
          aria-invalid={notWritten || undefined}
          {...(notWritten ? { 'aria-describedby': whyId } : {})}
        />
        {notWritten ? (
          <p id={whyId} role="alert" className="ct-caption-default pb-3 text-status-error-text">
            Write them down first, and then tick this box.
          </p>
        ) : null}
      </div>
      <Note icon={ShieldCheck}>Never give these codes to anyone, not even to someone from CredTeller.</Note>
    </>
  );
}
