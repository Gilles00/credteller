'use client';

import { useEffect } from 'react';

/**
 * A browser can keep a whole page for the way back, with everything that was typed or read in it. Someone else may sit there by
 * now, so such a page opens anew.
 */
export function AlwaysAnew(): null {
  useEffect(() => {
    const comesBack = ({ persisted }: PageTransitionEvent): void => {
      if (persisted) window.location.reload();
    };
    window.addEventListener('pageshow', comesBack);
    return () => {
      window.removeEventListener('pageshow', comesBack);
    };
  }, []);
  return null;
}
