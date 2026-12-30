import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';

const script = path.join(import.meta.dirname, 'e2e-api.sh');
const check = (address, more = {}) =>
  spawnSync('bash', [script, '--check'], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...more, TEST_ADMIN_DATABASE_URL: address },
    encoding: 'utf8',
    timeout: 20_000,
  });

test('the made-up people only go into a database on this machine', () => {
  for (const address of [
    'postgresql://postgres:postgres@db.example.com:5432/postgres',
    'postgresql://postgres:postgres@127.0.0.1:1,db.example.com:5432/postgres',
    'postgresql://postgres:postgres@127.0.0.1:1/postgres?host=db.example.com',
    'postgresql://postgres:postgres@127.0.0.1:1/postgres?hostaddr=192.0.2.1',
    'postgresql://postgres:x@db.example.com/@127.0.0.1:1/postgres',
    'postgresql://someone:else@127.0.0.1:1/postgres',
    'host=db.example.com user=postgres@127.0.0.1:1',
  ]) {
    const { status, stderr } = check(address);
    assert.equal(status, 1, address);
    assert.match(stderr, /Only a database on this machine/, address);
  }
});

test('nothing in the environment leads it elsewhere', () => {
  // Nobody listens on port 1. With the variable, it would try the other address.
  const { status, stderr } = check('postgresql://postgres:postgres@127.0.0.1:1/postgres', { PGHOSTADDR: '127.0.0.2' });
  assert.notEqual(status, 0);
  assert.match(stderr, /127\.0\.0\.1/);
  assert.doesNotMatch(stderr, /127\.0\.0\.2/);
});
