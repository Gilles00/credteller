import { test } from 'node:test';
import assert from 'node:assert/strict';

test('this check must fail on purpose', () => {
  assert.equal(1, 2);
});
