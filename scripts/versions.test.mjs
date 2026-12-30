import assert from 'node:assert/strict';
import { test } from 'node:test';

import { behind, chosen, registryUrl } from './versions.mjs';

const now = Date.parse('2026-12-23');
const ago = (days) => now - days * 86_400_000;

test('only stable releases that are 7 days old count', () => {
  const releases = [
    { version: '2.0.0', date: ago(100) },
    { version: '2.10.0', date: ago(30) },
    { version: '2.9.0', date: ago(40) },
    { version: '3.0.0-beta.1', date: ago(20) },
    { version: '3.0.0rc1', date: ago(20) },
    { version: '2.11.0', date: ago(2) },
  ];
  assert.deepEqual(behind('2.0.0', releases, now), { newest: '2.10.0', days: 33 });
  assert.equal(behind('2.10.0', releases, now), null);
});

test('the registry address encodes every slash of a package name', () => {
  assert.equal(registryUrl('npm @s/b'), 'https://registry.npmjs.org/@s%2Fb');
  assert.equal(registryUrl('npm next'), 'https://registry.npmjs.org/next');
  assert.equal(registryUrl('github a/b'), 'https://api.github.com/repos/a/b/releases?per_page=100');
  assert.equal(registryUrl('pypi django'), 'https://pypi.org/pypi/django/json');
});

test('it reads the packages from the files that name them', () => {
  const found = chosen({
    manifests: ['{"dependencies":{"a":"1.2.3","b":"catalog:"}}'],
    workspace: "packages:\n  - x\ncatalog:\n  '@s/b': 4.5.6\n  next: 16.5.1\n\n",
    pyproject: 'dependencies = [\n  "django==6.1.4",\n  "psycopg[binary,pool]==3.3.9",\n]\n',
  });
  assert.deepEqual(Object.fromEntries(found), {
    'npm a': '1.2.3',
    'npm @s/b': '4.5.6',
    'npm next': '16.5.1',
    'pypi django': '6.1.4',
    'pypi psycopg': '3.3.9',
  });
});
