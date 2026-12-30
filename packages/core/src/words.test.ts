import { describe, expect, it } from 'vitest';

import { ErrorCodeValues } from '@credteller/api-client';

import { wordsFor } from './words.ts';

describe('the words for what goes wrong', () => {
  it('are there for every code, without the code in them', () => {
    for (const code of [...ErrorCodeValues, 'NO_ANSWER']) {
      const { title, text } = wordsFor(code);
      expect(`${title} ${text}`).not.toMatch(/[A-Z]{2}|_|\d|error|server|request/);
      expect([title, text]).not.toContain('');
    }
  });

  it('are “Something went wrong” for a code that nobody knows', () => {
    for (const code of ['NEW_IN_2028', '', 'toString', '__proto__', undefined]) {
      expect(wordsFor(code).title).toBe('Something went wrong on our side');
    }
  });
});
