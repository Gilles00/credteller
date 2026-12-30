'use client';

import { useLayoutEffect, useRef, useState } from 'react';

/**
 * One request at a time: a second tap while one is out does nothing, also before the button shows that it is busy. When the
 * work says `leaving`, it stays busy, because another page is on its way.
 */
export function useOneAtATime(): [busy: boolean, run: (work: () => Promise<'leaving' | undefined>) => void] {
  const out = useRef(false);
  const [busy, setBusy] = useState(false);
  const run = (work: () => Promise<'leaving' | undefined>): void => {
    if (out.current) return;
    out.current = true;
    setBusy(true);
    void work().then((then) => {
      if (then === 'leaving') return;
      out.current = false;
      setBusy(false);
    });
  };
  return [busy, run];
}

/** How many seconds are left until this moment. By the clock, so that it is right again after a phone slept. */
export function useSecondsLeft(until: number): number {
  const [now, setNow] = useState(until);
  useLayoutEffect(() => {
    const look = (): void => {
      setNow(Date.now());
      if (Date.now() >= until) clearInterval(timer);
    };
    const timer = setInterval(look, 500);
    look();
    return () => {
      clearInterval(timer);
    };
  }, [until]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

/** 0:45, or 1:02:03 when it takes longer than an hour. */
export function clock(seconds: number): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60];
  return hours > 0
    ? `${String(hours)}:${two(minutes)}:${two(seconds % 60)}`
    : `${String(minutes)}:${two(seconds % 60)}`;
}
