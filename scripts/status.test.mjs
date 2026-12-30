// One agent stops halfway, and another one goes on: on the same computer, and on another one.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const STATUS = fileURLToPath(new URL('status.mjs', import.meta.url));
const root = mkdtempSync(path.join(tmpdir(), 'status-'));
after(() => rmSync(root, { recursive: true, force: true }));

const env = {
  PATH: process.env.PATH,
  HOME: root,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' });
const status = (cwd) => execFileSync(process.execPath, [STATUS], { cwd, env, encoding: 'utf8' });

const FILE = 'docs/delivery/work-items/m1/M1.2-sessions.md';
const item = (name, state, branch, needs, next) =>
  `# ${name}\n\nStatus: ${state}\nBranch: \`${branch}\`\nNeeds: ${needs}\n\n## Progress\n\n- [ ] 1. The table\n\n**Next:** ${next}\n`;

const origin = path.join(root, 'origin.git');
const first = path.join(root, 'first');
const second = path.join(root, 'second');

test('it says what to start when nothing is running', () => {
  git(root, 'init', '-q', '--bare', '-b', 'develop', origin);
  git(root, 'clone', '-q', origin, first);
  git(first, 'checkout', '-q', '-B', 'develop');
  mkdirSync(path.join(first, path.dirname(FILE)), { recursive: true });
  writeFileSync(
    path.join(first, 'docs/delivery/work-items/m1/M1.1-messages.md'),
    item('M1.1', 'DONE', 'feat/m1-1', '—', '—'),
  );
  const photos = path.join(first, 'docs/delivery/work-items/m1/M1.1a-photos.md');
  writeFileSync(photos, item('M1.1a', 'TODO', 'feat/m1-1a', 'M1.1, M2.2', 'step 1'));
  assert.match(status(first), /No other work item can start:\nM1\.1a waits for another\nOpen the next milestone/);
  writeFileSync(path.join(first, FILE), item('M1.2', 'TODO', 'feat/m1-2-sessions', 'M1.1', 'step 1'));
  writeFileSync(
    path.join(first, 'docs/delivery/work-items/m1/M1.10-people.md'),
    item('M1.10', 'TODO', 'feat/m1-10', 'M1.2', 'step 1'),
  );
  git(first, 'add', '.');
  git(first, 'commit', '-q', '-m', 'items');
  git(first, 'push', '-q', '-u', 'origin', 'develop');
  assert.match(status(first), /Start next:\n.*M1\.2-sessions\.md\nBranch: feat\/m1-2-sessions/);
});

test('on the same computer the next agent sees the step, and what was never saved', () => {
  git(first, 'switch', '-q', '-c', 'feat/m1-2-sessions');
  writeFileSync(
    path.join(first, FILE),
    item('M1.2', 'IN PROGRESS', 'feat/m1-2-sessions', 'M1.1', 'add the lock after 5 tries'),
  );
  git(first, 'commit', '-q', '-am', 'wip: sessions');
  git(first, 'push', '-q', '-u', 'origin', 'HEAD');
  writeFileSync(path.join(first, 'half.py'), 'half of a function');
  const text = status(first);
  assert.match(text, /Go on with: .*M1\.2-sessions\.md \(IN PROGRESS\)/);
  assert.match(text, /\*\*Next:\*\* add the lock after 5 tries/);
  assert.match(text, /\?\? half\.py/);
  assert.match(text, /Not pushed:\nnothing/);
});

test('on another computer it names the branch and its next step, also when that was pushed a moment ago', () => {
  git(root, 'clone', '-q', origin, second);
  appendFileSync(path.join(first, FILE), '\n');
  writeFileSync(
    path.join(first, FILE),
    readFileSync(path.join(first, FILE), 'utf8').replace('add the lock', 'test the lock'),
  );
  git(first, 'commit', '-q', '-am', 'feat(auth): lock after 5 tries');
  git(first, 'push', '-q');
  assert.match(
    status(second),
    /Unfinished branches.*\n- git switch feat\/m1-2-sessions {3}\(last saved .*lock after 5 tries\)\n {2}Next: test the lock/,
  );
});

test('a branch whose item is DONE is not picked up again', () => {
  git(second, 'commit', '-q', '--allow-empty', '-m', 'merge');
  writeFileSync(path.join(second, FILE), item('M1.2', 'DONE', 'feat/m1-2-sessions', 'M1.1', '—'));
  git(second, 'commit', '-q', '-am', 'feat: sessions');
  const text = status(second);
  assert.doesNotMatch(text, /Unfinished/);
  assert.match(text, /Start next:\n.*M1\.10-people\.md/);
});

test('an item that waits for Gordon is named, and the next one starts', () => {
  const people = path.join(second, 'docs/delivery/work-items/m1/M1.10-people.md');
  writeFileSync(people, item('M1.10', 'BLOCKED', 'feat/m1-10', 'M1.2', 'Gordon makes the account'));
  writeFileSync(people.replace('10-people', '11-roles'), item('M1.11', 'TODO', 'feat/m1-11', 'M1.2', 'step 1'));
  const text = status(second);
  assert.match(text, /Start next:\n.*M1\.11-roles\.md/);
  assert.match(text, /Waits for Gordon:\n.*M1\.10-people\.md\n {2}Next: Gordon makes the account/);

  // The same on its own branch, and when that branch isn't in develop yet.
  git(second, 'switch', '-q', '-c', 'feat/m1-10');
  assert.match(status(second), /Start next:\n.*M1\.11-roles\.md/);
  git(second, 'commit', '-q', '--allow-empty', '-m', 'half');
  git(second, 'switch', '-q', 'develop');
  assert.doesNotMatch(status(second), /git switch feat\/m1-10/);

  writeFileSync(people.replace('10-people', '11-roles'), item('M1.11', 'DONE', 'feat/m1-11', 'M1.2', '—'));
  rmSync(path.join(second, 'docs/delivery/work-items/m1/M1.1a-photos.md'));
  const last = status(second);
  assert.match(last, /No other work item can start:\nOpen the next milestone/);
  assert.doesNotMatch(last, /waits for another|Every work item is DONE/);
});

test('a folder that is not a repository yet, or lies inside another one, gives no false picture', () => {
  const inside = path.join(first, 'copy');
  mkdirSync(inside);
  assert.match(status(inside), /not a Git repository yet/);
});
