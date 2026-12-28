import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const tokens = read('../../../design/tokens/tokens.css');
const theme = read('./theme.css');

describe('the theme', () => {
  it('has a class for every colour role in Figma, and no colour of its own', () => {
    const roles = [...tokens.matchAll(/--ct-((?:surface|text|icon|border|status)-[a-z0-9-]+):/g)].map((m) => m[1]);
    expect(roles.length).toBeGreaterThan(40);
    for (const role of roles) expect(theme).toContain(`--color-${role ?? ''}: var(--ct-${role ?? ''});`);
    expect(theme).toContain('--color-*: initial;');
    expect(theme).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it('only uses tokens that exist', () => {
    for (const [, name] of theme.matchAll(/var\(--(ct-[a-z0-9-]+)\)/g)) expect(tokens).toContain(`--${name ?? ''}:`);
  });
});
