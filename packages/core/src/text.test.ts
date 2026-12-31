import { expect, test } from 'vitest';

import { capital, firstName, inARow } from './text.ts';

test('a first name, a row of words, and a capital', () => {
  expect(firstName('  Sarah  Nambi')).toBe('Sarah');
  expect(['', 'loans', 'loans and reports', 'loans, late loans and reports']).toEqual(
    [[], ['loans'], ['loans', 'reports'], ['loans', 'late loans', 'reports']].map((words) => inARow(words)),
  );
  expect(inARow(['loans', 'reports'], 'or')).toBe('loans or reports');
  expect(capital('see loans')).toBe('See loans');
});
