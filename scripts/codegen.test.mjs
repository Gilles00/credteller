import assert from 'node:assert/strict';
import { test } from 'node:test';

import { made, typeOf } from './codegen.mjs';

const ok = { 200: { description: 'x', content: { 'application/json': { schema: { type: 'string' } } } } };
const contract = (paths, schemas = {}) => ({
  paths,
  components: {
    schemas,
    responses: { Name: ok[200] },
    parameters: { Key: { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } } },
  },
});
const tight = (text) => text.replaceAll(/\s+/g, ' ');

test('each kind of value has its type', () => {
  const type = (schema) => tight(typeOf(schema, 'x'));
  assert.equal(type({ type: 'integer', minimum: 1 }), 'number');
  assert.equal(type({ type: ['string', 'null'], format: 'date' }), 'string | null');
  assert.equal(type({ type: 'string', enum: ["it's", 'b'] }), `"it's" | "b"`);
  assert.equal(type({ $ref: '#/components/schemas/Loan', description: 'One' }), 'Loan');
  assert.equal(type({ type: 'array', items: { type: ['integer', 'null'] } }), 'readonly (number | null)[]');
  assert.equal(
    type({ type: 'object', additionalProperties: { type: 'boolean' } }),
    'Readonly<Record<string, boolean>>',
  );
  assert.equal(
    type({ type: 'object', required: ['a'], properties: { a: { type: 'string' }, 'b-c': { type: 'number' } } }),
    '{ readonly "a": string; readonly "b-c"?: number; }',
  );
});

test('a call says what it needs, and what it answers', () => {
  const text = tight(
    made(
      contract({
        '/loans/{loan}': {
          parameters: [{ name: 'loan', in: 'path', required: true, schema: { type: 'string' } }],
          patch: {
            operationId: 'changeLoan',
            summary: 'Ends here */ or not',
            parameters: [
              { $ref: '#/components/parameters/Key' },
              { name: 'page', in: 'query', schema: { type: 'integer' } },
            ],
            requestBody: { required: true, content: { 'application/json': { schema: { type: 'boolean' } } } },
            responses: { ...ok, 204: { description: 'x' }, 404: { description: 'x' } },
          },
        },
      }),
    ),
  );
  assert.ok(
    text.includes('/** Ends here * / or not */ readonly changeLoan: { readonly path: { readonly "loan": string; };'),
  );
  assert.ok(text.includes('readonly query?: { readonly "page"?: number; }; readonly body: boolean;'));
  assert.ok(text.includes('readonly key: string; readonly answer: string | undefined; };'));
  assert.ok(text.includes('changeLoan: ["PATCH", "/loans/{loan}"],'));
  const shared = { 200: { $ref: '#/components/responses/Name' } };
  const name = made(contract({ '/name': { get: { operationId: 'name', responses: shared } } }));
  assert.ok(tight(name).includes('readonly name: { readonly answer: string; };'), 'an answer that calls share');
});

test('it stops at what it doesn’t know, and says where', () => {
  const refuses = (schema, words) => assert.throws(() => typeOf(schema, 'Loan.x'), words);
  refuses({ oneOf: [] }, /Loan\.x: .*oneOf/);
  refuses({ type: 'object' }, /without properties/);
  refuses({ type: 'object', required: ['b'], properties: { a: { type: 'string' } } }, /b is required/);
  refuses({ $ref: './other.yaml' }, /isn't one of the contract's schemas/);
  refuses({ type: 'money' }, /isn't a type/);
  refuses({}, /no type/);
  const call = (more) => () => made(contract({ '/x': { get: { operationId: 'x', responses: ok, ...more } } }));
  assert.throws(call({ parameters: [{ name: 'X-Any', in: 'header' }] }), /X-Any in header/);
  assert.throws(call({ responses: { 404: {} } }), /no answer/);
  assert.throws(call({ responses: { 200: { content: { 'text/csv': {} } } } }), /text\/csv/);
  assert.throws(call({ operationId: 'not-a-name' }), /can't be a name/);
  assert.throws(call({ responses: { 200: { $ref: '#/components/responses/Page' } } }), /get \/x 200: .*\$ref/);
  assert.throws(call({ requestBody: { $ref: '#/components/requestBodies/Loan' } }), /get \/x body: .*\$ref/);
  assert.throws(call({ callbacks: {} }), /callbacks/);
  assert.throws(
    () =>
      made(
        contract({
          '/x': { get: { operationId: 'x', responses: ok } },
          '/y': { get: { operationId: 'x', responses: ok } },
        }),
      ),
    /two calls have one name/,
  );
});
