'use client';

import { useEffect, useRef, type ReactNode } from 'react';

import { wordsFor } from '@credteller/core/words';
import { Banner, Button } from '@credteller/ui';

import type { ReadPages } from './data.tsx';

/** Under a long list: the button for the next page, or that this is everything. Nothing under a list of one page. */
export function ShowMore({ pages, error, more, readsMore }: ReadPages<unknown>): ReactNode {
  const end = useRef<HTMLParagraphElement>(null);
  const many = pages?.length ?? 0;
  const ended = many > 1 && !more;
  useEffect(() => {
    // The button that had the focus is gone.
    if (ended) end.current?.focus();
  }, [ended]);
  return (
    <div className="flex flex-col items-center gap-3">
      {error && !readsMore ? (
        <Banner tone="error" title={wordsFor(error.failure.code).title} className="w-full">
          {wordsFor(error.failure.code).text}
        </Banner>
      ) : null}
      <p role="status" className="sr-only">
        {many > 1 && more && !error ? `Page ${String(many)} is there` : ''}
      </p>
      {more ? (
        <Button variant="secondary" loading={readsMore} onClick={more}>
          Show more
        </Button>
      ) : null}
      {ended ? (
        <p ref={end} tabIndex={-1} className="ct-caption-default text-text-secondary">
          That is everything.
        </p>
      ) : null}
    </div>
  );
}
