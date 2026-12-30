'use client';

import { useEffect } from 'react';

/**
 * A browser can keep a whole page for the way back, with everything that was typed or read in it. Someone else may sit there by
 * now, so such a page opens anew.
 */
export function AlwaysAnew(): null {
  useEffect(() => {
    // Kept blank, because the browser shows what it kept until the new page is there.
    const leaves = ({ persisted }: PageTransitionEvent): void => {
      if (persisted) document.documentElement.hidden = true;
    };
    const comesBack = ({ persisted }: PageTransitionEvent): void => {
      if (persisted) window.location.reload();
    };
    window.addEventListener('pagehide', leaves);
    window.addEventListener('pageshow', comesBack);
    return () => {
      window.removeEventListener('pagehide', leaves);
      window.removeEventListener('pageshow', comesBack);
    };
  }, []);
  return null;
}
