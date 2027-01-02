// What a line of the record says about a change, in the same way for a lender and for staff. The words for each kind of line
// are in the apps.
import type { Level } from './access.ts';

type Values = Readonly<Record<string, unknown>>;

export const textIn = (values: Values, field: string): string | undefined => {
  const value = values[field];
  return typeof value === 'string' ? value : undefined;
};

/** "role Cashier → Accountant", or only what it became. Nothing when it stayed the same. */
export function change(name: string, before: string | undefined, after: string | undefined): string[] {
  if (before === after || after === undefined) return [];
  return [before === undefined ? after : `${name} ${before} → ${after}`];
}

/** "now called Field officer" */
export function renamed(old: Values, now: Values): string[] {
  const [before, after] = [textIn(old, 'name'), textIn(now, 'name')];
  return before === undefined || after === undefined || before === after ? [] : [`now called ${after}`];
}

const isLevel = (value: unknown): value is Level => value === 'no' || value === 'see' || value === 'change';

/** "Reports: no access → can see", for each feature of a role that has another level. */
export function levels<Feature extends string>(
  features: readonly { readonly feature: Feature; readonly name: string }[],
  old: Values,
  now: Values,
  word: (level: Level, feature: Feature) => string,
): string[] {
  return features.flatMap(({ feature, name }) => {
    const [before, after] = [old[feature], now[feature]];
    if (!isLevel(before) || !isLevel(after) || before === after) return [];
    return [`${name}: ${word(before, feature).toLowerCase()} → ${word(after, feature).toLowerCase()}`];
  });
}
