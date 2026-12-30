import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { missingIn, passwordRules } from './password.ts';

describe('what a new password must have', () => {
  it('says what is missing', () => {
    expect(missingIn('horse battery 9')).toBe('');
    expect(missingIn('horse 9')).toBe('At least 8 characters.');
    expect(missingIn('horse battery')).toBe('At least one number.');
    expect(missingIn('12345678')).toBe('At least one letter.');
    expect(missingIn('')).toBe('At least 8 characters. At least one number. At least one letter.');
    expect(missingIn('horse 9', 12)).toBe('At least 12 characters.');
  });

  it('counts signs as the API does: any script, and one sign is one', () => {
    expect(missingIn('كلمةسرية٩')).toBe('');
    expect(missingIn('😀😀😀😀a1')).toBe('At least 8 characters.');
    expect(missingIn('\uFDFA1')).toBe('At least 8 characters.'); // One sign that is written out as eighteen.
  });

  it('has the words of the API', () => {
    const api = readFileSync(new URL('../../../apps/api/credteller/accounts/passwords.py', import.meta.url), 'utf8');
    for (const { words } of passwordRules('')) {
      expect(api).toContain(`"${words.replace(' 8 ', ' {SHORTEST[kind]} ')}."`);
    }
  });
});
