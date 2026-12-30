// Makes packages/api-client/src/made.ts from the contract: a type for everything that is said, and every call by name.
// `pnpm codegen` writes it; `pnpm codegen --check`, in CI, fails when the saved file is another one.
// It knows only what our contract uses, and stops at anything else, so that nothing is left out without a word.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CONTRACT = 'docs/contracts/http/openapi.yaml';
const MADE = 'packages/api-client/src/made.ts';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const SCALARS = { string: 'string', integer: 'number', number: 'number', boolean: 'boolean', null: 'null' };
// Said about a value, and checked by the server. A type can't say it.
const CHECKED_BY_THE_SERVER = new Set(
  'description format pattern minLength maxLength minimum maximum minItems maxItems uniqueItems default example examples'.split(
    ' ',
  ),
);

const quoted = (text) => JSON.stringify(text);
const union = (parts) => [...new Set(parts)].join(' | ');

function name(text, pattern, where) {
  if (!pattern.test(text)) throw new Error(`${where}: ${quoted(text)} can't be a name in TypeScript`);
  return text;
}

function comment(text) {
  return text ? `/** ${text.trim().replaceAll(/\s+/g, ' ').replaceAll('*/', '* /')} */\n` : '';
}

function only(thing, known, where) {
  const strange = Object.keys(thing).filter((key) => !known.includes(key) && !key.startsWith('x-'));
  if (strange.length > 0) throw new Error(`${where}: scripts/codegen.mjs doesn't know ${strange.join(', ')} yet`);
}

/** The TypeScript type of a schema. */
export function typeOf(schema, where) {
  const said = Object.fromEntries(Object.entries(schema).filter(([key]) => !CHECKED_BY_THE_SERVER.has(key)));
  if (said.$ref) {
    only(said, ['$ref'], where);
    const [, to] = /^#\/components\/schemas\/(.+)$/.exec(said.$ref) ?? [];
    if (!to) throw new Error(`${where}: ${said.$ref} isn't one of the contract's schemas`);
    return name(to, /^[A-Z][A-Za-z0-9]*$/, where);
  }
  only(said, ['type', 'enum', 'properties', 'required', 'additionalProperties', 'items'], where);
  if (said.enum) return union(said.enum.map(quoted));
  if (!said.type) throw new Error(`${where}: no type`);
  return union(
    [said.type].flat().map((type) => {
      if (type === 'array') return `readonly (${typeOf(said.items ?? {}, `${where}[]`)})[]`;
      if (type === 'object') return objectOf(said, where);
      if (!Object.hasOwn(SCALARS, type)) throw new Error(`${where}: ${type} isn't a type`);
      return SCALARS[type];
    }),
  );
}

function objectOf({ properties, required = [], additionalProperties: others }, where) {
  if (!properties) {
    if (typeof others !== 'object') throw new Error(`${where}: an object without properties`);
    return `Readonly<Record<string, ${typeOf(others, `${where}.*`)}>>`;
  }
  if (typeof others === 'object') throw new Error(`${where}: properties and additionalProperties together`);
  const missing = required.filter((key) => !Object.hasOwn(properties, key));
  if (missing.length > 0) throw new Error(`${where}: ${missing.join(', ')} is required, but isn't a property`);
  const rows = Object.entries(properties).map(
    ([key, schema]) =>
      `${comment(schema.description)}readonly ${quoted(key)}${required.includes(key) ? '' : '?'}: ${typeOf(schema, `${where}.${key}`)};`,
  );
  return `{\n${rows.join('\n')}\n}`;
}

function json(content, where) {
  if (!content) return 'undefined';
  only(content, ['application/json'], where);
  return typeOf(content['application/json'].schema, where);
}

/** What a call needs, and what it answers when all is well. */
function callOf(contract, operation, shared, where) {
  only(
    operation,
    'operationId tags summary description security deprecated parameters requestBody responses'.split(' '),
    where,
  );
  const groups = { path: [], query: [] };
  let key = false;
  for (const given of [...shared, ...(operation.parameters ?? [])]) {
    const parameter = given.$ref ? contract.components.parameters[given.$ref.split('/').at(-1)] : given;
    if (parameter.in === 'header' && parameter.name === 'Idempotency-Key') key = true;
    else if (Object.hasOwn(groups, parameter.in)) groups[parameter.in].push(parameter);
    else throw new Error(`${where}: scripts/codegen.mjs doesn't know ${parameter.name} in ${parameter.in} yet`);
  }
  const rows = Object.entries(groups).flatMap(([group, parameters]) => {
    if (parameters.length === 0) return [];
    const properties = Object.fromEntries(
      parameters.map(({ name: called, schema, description }) => [called, { description, ...schema }]),
    );
    const required = parameters.filter((parameter) => parameter.required).map((parameter) => parameter.name);
    return `readonly ${group}${required.length > 0 ? '' : '?'}: ${objectOf({ properties, required }, `${where} ${group}`)};`;
  });
  if (operation.requestBody) {
    only(operation.requestBody, ['description', 'required', 'content'], `${where} body`);
    const { content, required = false } = operation.requestBody;
    rows.push(`readonly body${required ? '' : '?'}: ${json(content, `${where} body`)};`);
  }
  if (key)
    rows.push('/** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */');
  if (key) rows.push('readonly key: string;');
  const good = Object.entries(operation.responses)
    .filter(([status]) => status.startsWith('2'))
    .map(([status, given]) => {
      const [, shared] = /^#\/components\/responses\/(.+)$/.exec(given.$ref ?? '') ?? [];
      return [status, contract.components.responses?.[shared] ?? given];
    });
  for (const [status, answer] of good) only(answer, ['description', 'headers', 'content'], `${where} ${status}`);
  if (good.length === 0) throw new Error(`${where}: no answer for when all is well`);
  rows.push(`readonly answer: ${union(good.map(([status, { content }]) => json(content, `${where} ${status}`)))};`);
  return `{\n${rows.join('\n')}\n}`;
}

export function made(contract) {
  const types = Object.entries(contract.components.schemas).map(([called, schema]) => {
    const type = typeOf(schema, called);
    const what = name(called, /^[A-Z][A-Za-z0-9]*$/, called);
    if (schema.enum) {
      const values = `export const ${what}Values = [${schema.enum.map(quoted).join(', ')}] as const;\n`;
      return `${values}${comment(schema.description)}export type ${what} = (typeof ${what}Values)[number];\n`;
    }
    return `${comment(schema.description)}export type ${what} = ${type};\n`;
  });
  const calls = Object.entries(contract.paths).flatMap(([address, { parameters = [], ...operations }]) =>
    Object.entries(operations).map(([method, operation]) => {
      const where = `${method} ${address}`;
      if (!METHODS.includes(method)) throw new Error(`${where}: scripts/codegen.mjs doesn't know ${method} yet`);
      const called = name(operation.operationId, /^[a-z][A-Za-z0-9]*$/, where);
      return {
        called,
        type: `${comment(operation.summary)}readonly ${called}: ${callOf(contract, operation, parameters, where)};`,
        address: `${called}: [${quoted(method.toUpperCase())}, ${quoted(address)}],`,
      };
    }),
  );
  if (new Set(calls.map(({ called }) => called)).size !== calls.length) throw new Error('two calls have one name');
  return [
    `// Made from ${CONTRACT} by \`pnpm codegen\`. Never change it by hand: CI makes it again and compares.\n`,
    ...types,
    '/** Every call by its name: what it needs, and what it answers when all is well. */',
    `export interface Calls {\n${calls.map(({ type }) => type).join('\n')}\n}\n`,
    `export const ADDRESSES = {\n${calls.map(({ address }) => address).join('\n')}\n} as const satisfies Record<keyof Calls, readonly [string, string]>;\n`,
  ].join('\n');
}

/** The contract as JSON. Redocly reads the YAML, as `pnpm contracts:lint` does. */
function readContract() {
  const folder = mkdtempSync(path.join(tmpdir(), 'credteller-codegen-'));
  try {
    const file = path.join(folder, 'openapi.json');
    const { status, stderr } = spawnSync(
      path.join(ROOT, 'node_modules/.bin/redocly'),
      ['bundle', CONTRACT, '--output', file],
      { cwd: ROOT, encoding: 'utf8', env: { ...process.env, REDOCLY_TELEMETRY: 'off' } },
    );
    if (status !== 0) throw new Error(`Redocly can't read the contract:\n${stderr}`);
    return JSON.parse(readFileSync(file, 'utf8'));
  } finally {
    rmSync(folder, { recursive: true });
  }
}

async function main() {
  const { format, resolveConfig } = await import('prettier');
  const file = path.join(ROOT, MADE);
  const text = await format(made(readContract()), { ...(await resolveConfig(file)), filepath: file });
  if (!process.argv.includes('--check')) {
    writeFileSync(file, text);
    console.log(`${MADE} is made.`);
  } else if (readFileSync(file, 'utf8') === text) {
    console.log(`${MADE} is what the contract says.`);
  } else {
    console.error(`${MADE} isn't what the contract says. Run \`pnpm codegen\`, and commit what it makes.`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
