import { describe, expect, it } from 'vitest';

import { changes, opens } from './access.ts';

describe('access', () => {
  const cashier = { collections: 'change', loans: 'see', reports: 'no' } as const;

  it('opens a page with See or Change on one of its features, and with nothing else', () => {
    expect(opens(cashier, ['collections'])).toBe(true);
    expect(opens<string>(cashier, ['reports', 'loans'])).toBe(true);
    expect(opens(cashier, ['reports'])).toBe(false);
    expect(opens<string>(cashier, ['users'])).toBe(false);
    expect(opens(cashier, [])).toBe(false);
    expect(opens({}, 'everyone')).toBe(true);
  });

  it('lets only Change change something', () => {
    expect(changes(cashier, 'collections')).toBe(true);
    expect(changes(cashier, 'loans')).toBe(false);
    expect(changes<string>(cashier, 'users')).toBe(false);
  });
});
