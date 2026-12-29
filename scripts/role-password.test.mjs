import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { scramVerifier } from './role-password.mjs';

const script = fileURLToPath(new URL('./role-password.mjs', import.meta.url));
const run = (cwd) => spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });

test('the check value is the one from the standard (RFC 7677)', () => {
  const salt = Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64');
  assert.equal(
    scramVerifier('pencil', salt),
    'SCRAM-SHA-256$4096:W22ZaJ0SNY7soEsUEjb6gQ==$WG5d8oPm3OtcPnkdi4Uo7BkeZkBFzpcXkuLmtbsT4qY=:wfPLwcE6nTWhTAmQ7tl2KeoiWGPlZqQxSrmfPwDl2dU=',
  );
});

test('the password goes to a file only its owner can read, never to the terminal', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'credteller-role-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const result = run(dir);
  assert.equal(result.status, 0, result.stderr);
  const file = path.join(dir, '.env.role-password');
  const password = readFileSync(file, 'utf8');
  assert.match(password, /^[A-Za-z0-9_-]{40}$/);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.ok(!result.stdout.includes(password) && !result.stderr.includes(password));
  assert.match(result.stdout, /alter role credteller_api with password 'SCRAM-SHA-256\$/);
});

test('Git ignores the file the password is written to', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  assert.equal(spawnSync('git', ['check-ignore', '-q', '.env.role-password'], { cwd: root }).status, 0);
});

test('it refuses to write over a file that is already there', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'credteller-role-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, '.env.role-password'), 'from before');
  const result = run(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /already there/);
  assert.equal(readFileSync(path.join(dir, '.env.role-password'), 'utf8'), 'from before');
});
