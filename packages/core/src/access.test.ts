import { describe, expect, it } from 'vitest';

import { changes, opens } from './access.ts';
import { madeUpPerson } from './made-up.ts';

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

describe('a made-up person', () => {
  const people = { cashier: 'Patience' };
  const pick = (asked: string | undefined, environment: Record<string, string>): string =>
    madeUpPerson(people, 'Brian', asked, environment);

  it('is chosen only where the server allows it', () => {
    expect(pick('cashier', { MADE_UP_USERS: 'yes' })).toBe('Patience');
    expect(pick('cashier', { NODE_ENV: 'development' })).toBe('Patience');
    expect(pick('cashier', { NODE_ENV: 'production' })).toBe('Brian');
    expect(pick('cashier', { MADE_UP_USERS: '' })).toBe('Brian');
  });

  it('is the first one for a name that isn’t there', () => {
    for (const asked of [undefined, 'nobody', 'constructor', '__proto__']) {
      expect(pick(asked, { MADE_UP_USERS: 'yes' })).toBe('Brian');
    }
  });
});
