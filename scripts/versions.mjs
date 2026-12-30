// Which packages are behind? Compares every package we chose with its newest stable release that is at least 7 days
// old. `pnpm versions` shows the list; `--max-days 45` also fails when one has been behind for longer than that.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { OASDIFF } from './contract-breaking.mjs';

const DAY = 86_400_000;
const WAIT_DAYS = 7;
const STABLE = /^\d+(\.\d+)*$/;

export const compare = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  }
  return 0;
};

/** releases: [{ version, date }]. How long a newer release has been ready to use, and the newest one. */
export function behind(current, releases, now) {
  const ready = releases
    .filter(
      ({ version, date }) => STABLE.test(version) && now - date >= WAIT_DAYS * DAY && compare(version, current) > 0,
    )
    .sort((a, b) => compare(a.version, b.version));
  if (ready.length === 0) return null;
  const first = Math.min(...ready.map(({ date }) => date));
  return { newest: ready.at(-1).version, days: Math.floor((now - first) / DAY) - WAIT_DAYS };
}

/** The packages we name ourselves, from the files that name them. */
export function chosen({ manifests, workspace, pyproject }) {
  const found = new Map();
  for (const text of manifests) {
    const { dependencies, devDependencies } = JSON.parse(text);
    for (const [name, version] of Object.entries({ ...dependencies, ...devDependencies })) {
      if (STABLE.test(version)) found.set(`npm ${name}`, version);
    }
  }
  const catalog = /^catalog:\n((?: {2}.*\n)+)/m.exec(workspace)?.[1] ?? '';
  for (const [, name, version] of catalog.matchAll(/^ {2}'?([^':]+)'?: (\S+)$/gm)) found.set(`npm ${name}`, version);
  for (const [, name, version] of pyproject.matchAll(/^\s+"([a-z0-9-]+)(?:\[[^\]]+\])?==([^"]+)"/gm)) {
    found.set(`pypi ${name}`, version);
  }
  return found;
}

/** The address that lists every release of a package, such as `npm @s/b`, `pypi django` or `github oasdiff/oasdiff`. */
export function registryUrl(id) {
  const [registry, name] = id.split(' ');
  if (registry === 'github') return `https://api.github.com/repos/${name}/releases?per_page=100`;
  return registry === 'npm'
    ? `https://registry.npmjs.org/${name.replaceAll('/', '%2F')}`
    : `https://pypi.org/pypi/${name}/json`;
}

async function releasesOf(id) {
  const [registry] = id.split(' ');
  // Without a key GitHub answers a shared address only a few times an hour.
  const key = registry === 'github' ? process.env.GITHUB_TOKEN : undefined;
  const headers = key ? { Authorization: `Bearer ${key}` } : {};
  const response = await fetch(registryUrl(id), { headers, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`${id}: the registry answered ${response.status}`);
  const body = await response.json();
  if (registry === 'github') {
    return body
      .filter(({ draft, prerelease }) => !draft && !prerelease)
      .map(({ tag_name: tag, published_at: date }) => ({ version: tag.replace(/^v/, ''), date: Date.parse(date) }));
  }
  if (registry === 'npm') {
    return Object.keys(body.versions)
      .filter((version) => !body.versions[version].deprecated)
      .map((version) => ({ version, date: Date.parse(body.time[version]) }));
  }
  return Object.entries(body.releases)
    .filter(([, files]) => files.length > 0 && !files.every((file) => file.yanked))
    .map(([version, files]) => ({ version, date: Date.parse(files[0].upload_time_iso_8601) }));
}

async function main() {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const packages = chosen({
    manifests: ['package.json', '.github/deploy-tools/package.json'].map(read),
    workspace: read('pnpm-workspace.yaml'),
    pyproject: read('apps/api/pyproject.toml'),
  });
  packages.set('github oasdiff/oasdiff', OASDIFF.version);
  const limit = process.argv.includes('--max-days')
    ? Number(process.argv[process.argv.indexOf('--max-days') + 1])
    : Infinity;
  const rows = await Promise.all(
    [...packages].map(async ([id, version]) => ({
      id,
      version,
      gap: behind(version, await releasesOf(id), Date.now()),
    })),
  );
  const late = rows.filter(({ gap }) => gap).sort((a, b) => b.gap.days - a.gap.days);
  for (const { id, version, gap } of late)
    console.log(`${id}: ${version} -> ${gap.newest} (ready for ${gap.days} days)`);
  console.log(`${packages.size} packages checked, ${late.length} behind.`);
  if (late.some(({ gap }) => gap.days > limit)) {
    console.error(
      `Some have been behind for more than ${limit} days: update them (docs/architecture/dependencies.md).`,
    );
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
