import type { ReactNode } from 'react';

export interface Fact {
  label: string;
  value: string;
}

/** A grey card with what is known: a quiet word at the left, and the answer at the right (Figma, Users and roles 3a and 4). */
export function Facts({ facts }: { facts: readonly Fact[] }): ReactNode {
  return (
    <dl className="flex flex-col gap-3 rounded-lg bg-surface-subtle p-4">
      {facts.map(({ label, value }) => (
        <div key={label} className="flex justify-between gap-3">
          <dt className="ct-body-default shrink-0 text-text-secondary">{label}</dt>
          <dd className="ct-body-default-medium min-w-0 text-right wrap-anywhere text-text-primary">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
