// What a person may do with each feature (docs/mvp-spec/02-users-and-roles.md). It only decides what a menu shows: the
// server checks every request again, and a hidden page protects nothing.

/** "Yes" in the specification's tables is `change`. A feature that isn't in the plan, or isn't named, is `no`. */
export type Level = 'no' | 'see' | 'change';
export type Access<Feature extends string> = Readonly<Partial<Record<Feature, Level>>>;

/** Which feature opens a page: one of these is enough. */
export type OpenedBy<Feature extends string> = 'everyone' | readonly Feature[];

export function opens<Feature extends string>(access: Access<Feature>, by: OpenedBy<Feature>): boolean {
  return by === 'everyone' || by.some((feature) => (access[feature] ?? 'no') !== 'no');
}

export function changes<Feature extends string>(access: Access<Feature>, feature: Feature): boolean {
  return access[feature] === 'change';
}
