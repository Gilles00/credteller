// Fails when the contract takes something away that it had: within /v1 a change only adds (docs/contracts/README.md).
// `pnpm contracts:breaking` compares with develop, or with the commit that is named after it. oasdiff does the comparing.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CONTRACT = 'docs/contracts/http/openapi.yaml';

/** A new version: change both, with the sum from `checksums.txt` of its release. `pnpm versions` says when. */
export const OASDIFF = {
  version: '1.46.0',
  sha256: 'f426537c8798109d096d2b72e63b02bfcc1de03f3b732c215032b872f76b39c9',
};

// Where our rule isn't oasdiff's own. It lets some things go that a client doesn't have to use, and it stops at a new value
// in an answer. We may add one: a client treats what it doesn't know as unknown.
const LEVELS = {
  'response-optional-property-removed': 'err',
  'response-non-success-status-removed': 'err',
  'optional-response-header-removed': 'err',
  'response-property-enum-value-removed': 'err',
  'response-mediatype-enum-value-removed': 'err',
  // The apps' calls have these names.
  'api-operation-id-removed': 'err',
  // Called old first, and then taken away: also only in /v2.
  'api-path-removed-with-deprecation': 'err',
  'api-removed-with-deprecation': 'err',
  'request-parameter-removed-with-deprecation': 'err',
  'request-property-removed-with-deprecation': 'err',
  'response-required-property-removed-with-deprecation': 'err',
  'response-property-enum-value-added': 'info',
  'response-mediatype-enum-value-added': 'info',
};

/** The program, downloaded once, and only the file that we know. */
async function oasdiff() {
  const file = path.join(ROOT, 'node_modules/.cache/oasdiff', OASDIFF.version, 'oasdiff');
  if (existsSync(file)) return file;
  if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('oasdiff is set up for Linux x64 only');
  const name = `oasdiff_${OASDIFF.version}_linux_amd64.tar.gz`;
  const response = await fetch(`https://github.com/oasdiff/oasdiff/releases/download/v${OASDIFF.version}/${name}`, {
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`oasdiff: GitHub answered ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());
  const sum = createHash('sha256').update(archive).digest('hex');
  if (sum !== OASDIFF.sha256) throw new Error(`oasdiff isn't the file that we know: its sum is ${sum}`);
  mkdirSync(path.dirname(file), { recursive: true });
  const folder = mkdtempSync(path.join(path.dirname(file), 'new-'));
  try {
    const { status, stderr } = spawnSync('tar', ['-xzf', '-', '-C', folder, 'oasdiff'], { input: archive });
    if (status !== 0) throw new Error(`oasdiff can't be unpacked: ${stderr}`);
    renameSync(path.join(folder, 'oasdiff'), file);
  } finally {
    rmSync(folder, { recursive: true });
  }
  return file;
}

/** What was taken away between two contracts, one line for each. Nothing when a change only adds. */
export async function takenAway(before, after) {
  // oasdiff says nothing about what goes after this date.
  if (/x-sunset/i.test(after)) return ['x-sunset is a day to take something away, and within /v1 nothing goes'];
  const program = await oasdiff();
  const folder = mkdtempSync(path.join(tmpdir(), 'credteller-contract-'));
  try {
    const [old, now, levels] = ['before.yaml', 'after.yaml', 'levels.txt'].map((name) => path.join(folder, name));
    writeFileSync(old, before);
    writeFileSync(now, after);
    writeFileSync(
      levels,
      Object.entries(LEVELS)
        .map((row) => `${row.join(' ')}\n`)
        .join(''),
    );
    const { status, stdout, stderr } = spawnSync(
      program,
      ['breaking', old, now, '--severity-levels', levels, '--format', 'json', '--allow-external-refs=false'],
      { cwd: folder, encoding: 'utf8', env: {} },
    );
    if (status !== 0) throw new Error(`oasdiff can't compare the contracts:\n${stderr}`);
    return JSON.parse(stdout || '[]').map(({ operation, path: address, text }) =>
      [[operation, address].filter(Boolean).join(' '), text].filter(Boolean).join(': '),
    );
  } finally {
    rmSync(folder, { recursive: true });
  }
}

function git(...words) {
  const { status, stdout, stderr } = spawnSync('git', words, { cwd: ROOT, encoding: 'utf8' });
  if (status !== 0) throw new Error(`git ${words.join(' ')}: ${stderr}`);
  return stdout;
}

async function main() {
  const base = process.argv[2] ?? git('merge-base', 'HEAD', 'origin/develop').trim();
  const lost = await takenAway(git('show', `${base}:${CONTRACT}`), readFileSync(path.join(ROOT, CONTRACT), 'utf8'));
  for (const line of lost) console.error(line);
  if (lost.length > 0) {
    console.error(`\nThis takes something away. Within /v1 a change only adds (docs/contracts/README.md).`);
    process.exitCode = 1;
  } else {
    console.log(`${CONTRACT} takes nothing away that ${base.slice(0, 12)} had.`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
