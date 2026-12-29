import type { ReactNode } from 'react';

/** The mark and the name, and in the console a tag that says whose screens these are: "Admin", "Sales". */
export function Brand({ tag }: { tag?: ReactNode }): ReactNode {
  return (
    <span className="flex items-center gap-2">
      <span
        aria-hidden
        className="ct-label-default flex size-8 items-center justify-center rounded-sm bg-surface-brand text-text-on-brand"
      >
        C
      </span>
      <span className="ct-heading-h4 text-text-primary">CredTeller</span>
      {tag}
    </span>
  );
}
