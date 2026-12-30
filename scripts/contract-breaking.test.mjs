import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { takenAway } from './contract-breaking.mjs';

const contract = readFileSync(new URL('../docs/contracts/http/openapi.yaml', import.meta.url), 'utf8');

/** What the check says about our own contract with one text in the place of another. */
function change(from, to) {
  assert.ok(contract.includes(from), `the contract has no ${from}`);
  return takenAway(
    contract,
    contract.replace(from, () => to),
  );
}

test('what an app may use can’t go', async () => {
  const gone = {
    'an address': ['  /health/late:', '  /health/slow:'],
    'the name of a call': ['operationId: workLate', 'operationId: workBehind'],
    'a header': ['        Retry-After:', '        Wait:'],
    'a field': ['        version: { type: string, description: The Git commit that is running }\n', ''],
    'a field that isn’t always there': ['        detail: { type: string }\n', ''],
    'a field’s promise to be there': ['[status, environment, version, database]', '[status, environment, database]'],
    'a kind of value': ['environment: { type: string }', 'environment: { type: integer }'],
    'a value that may be sent': ['enum: [web, lender, console]', 'enum: [web, lender]'],
    'an error code': ['        - CONFLICT\n', ''],
    'an answer': ["        '429': { $ref: '#/components/responses/TooManyRequests' }\n", ''],
  };
  for (const [what, [from, to]] of Object.entries(gone)) {
    assert.notDeepEqual(await change(from, to), [], `${what} went, and nobody said so`);
  }
});

test('what is called old first can’t go either', async () => {
  const old = (more) => contract.replace('operationId: workLate', (name) => `deprecated: true\n      ${more}${name}`);
  const after = contract.replace(/ {2}\/health\/late:\n(?: {4}.*\n)+/, '');
  assert.notEqual(after, contract);
  assert.deepEqual(await takenAway(contract, old('')), []);
  assert.match((await takenAway(old(''), after)).join('\n'), /^GET \/health\/late: /);
  // With a day to end that has passed, oasdiff would let it go. So there can't be such a day.
  assert.match((await takenAway(contract, old("x-sunset: '2026-01-01'\n      "))).join('\n'), /x-sunset/);
});

test('a request that was good stays good', async () => {
  const more = await change(
    'required: [app, side, kind, places]\n      properties:\n',
    'required: [app, side, kind, places, more]\n      properties:\n        more: { type: string }\n',
  );
  assert.match(more.join('\n'), /^POST \/problems: added the new required request property `more`/);
});

test('a change that only adds is fine', async () => {
  assert.deepEqual(await takenAway(contract, contract), []);
  const added = [
    ['        - UNAVAILABLE\n', '        - UNAVAILABLE\n        - LOCKED\n'],
    [
      '        environment: { type: string }\n',
      '        environment: { type: string }\n        city: { type: string }\n',
    ],
    ['enum: [web, lender, console]', 'enum: [web, lender, console, mobile]'],
    ["        '204':\n", "        '409':\n          description: No\n        '204':\n"],
  ];
  for (const [from, to] of added) assert.deepEqual(await change(from, to), [], to);
});
