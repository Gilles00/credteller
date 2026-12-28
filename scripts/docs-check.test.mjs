import assert from 'node:assert/strict';
import { test } from 'node:test';

import { builds, coverage, headings, links } from './docs-check.mjs';

test('links to other files are found; web addresses and code are not', () => {
  assert.deepEqual(links('[a](b.md#c) [d](https://x.test) `[e](f.md)`\n```\n[g](h.md)\n```\n'), ['b.md#c']);
});

test('a range counts every id in it', () => {
  assert.deepEqual(builds('**Builds:** F1, F40 to F42, R5\n'), ['F1', 'F40', 'F41', 'F42', 'R5']);
});

test('a feature in no milestone, in two, or made up is a problem', () => {
  const wanted = headings('## F1. A\n## F2. B\n## F3. C\n', 'F');
  assert.deepEqual(
    coverage(wanted, [
      ['M1', ['F1', 'F2']],
      ['M2', ['F2', 'F9']],
    ]),
    ['M2 builds F9, which is not in the specification', 'F2 is in M1 and M2', 'F3 is in no milestone'],
  );
});
