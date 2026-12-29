// For the pipeline (.github/workflows/deploy.yml), around the deployment of one app:
//   node scripts/live.mjs now                      prints the id of the version that is live, or nothing before the first one
//   node scripts/live.mjs check <made> <before>    stops with an error unless the version just made is live and works
// A version that is live and doesn't work is replaced by the one before. <made> is what `vercel deploy` printed.
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const TRIES = 8;
const PAUSE = 5000;

/** The new version's own address: the last one that Vercel printed. */
export function madeHost(printed) {
  return [...printed.matchAll(/https:\/\/([a-z0-9-]+\.vercel\.app)\b/g)].at(-1)?.[1] ?? null;
}

/** What Vercel knows about one project. `request` is fetch, or a made-up one in a test. */
export function vercel({ project, team, token, request = fetch }) {
  const call = async (method, path) => {
    const response = await request(`https://api.vercel.com${path}?teamId=${encodeURIComponent(team)}`, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 404 && method === 'GET') return null;
    if (!response.ok) throw new Error(`Vercel answered ${response.status} to ${method} ${path}`);
    return response.json().catch(() => null);
  };
  return {
    async address() {
      const { domains = [] } = (await call('GET', `/v9/projects/${project}/domains`)) ?? {};
      const main = domains.find((d) => d.verified && !d.redirect && !d.gitBranch);
      if (!main) throw new Error('This project has no address of its own');
      return main.name;
    },
    async live(address) {
      const version = await call('GET', `/v13/deployments/${address}`);
      return version && { id: version.id, host: version.url };
    },
    promote: (id) => call('POST', `/v10/projects/${project}/promote/${id}`),
  };
}

/** Nothing when the app works, or what is wrong. */
export async function problem({ app, address, sha, target, request = fetch }) {
  const get = (path) =>
    request(`https://${address}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
  try {
    if (app !== 'api') {
      const page = await get('/');
      if (page.status >= 400) return `the first page answers ${page.status}`;
    }
    const health = await get(app === 'api' ? '/v1/health' : '/api/v1/health');
    const said = await health.json().catch(() => ({}));
    if (health.status !== 200 || said.status !== 'ok') return `the health check answers ${health.status}`;
    if (said.environment !== target) return 'the health check is of another environment';
    if (said.version !== sha) return 'the API that answers is another version';
    return null;
  } catch (error) {
    return `no answer (${error.name})`;
  }
}

/** Tries until `done` gives something, and gives the last answer. */
async function until(done, pause) {
  let answer;
  for (let i = 0; i < TRIES; i += 1) {
    if (i > 0) await pause(PAUSE);
    answer = await done();
    if (answer.ok) return answer;
  }
  return answer;
}

/** Throws unless the version just made is live and works. Puts the version before back when it doesn't work. */
export async function check({
  hub,
  app,
  sha,
  target,
  made,
  before,
  request = fetch,
  pause = sleep,
  say = console.log,
}) {
  const host = madeHost(made);
  if (!host) throw new Error("Vercel didn't print the address of the new version");
  const address = await hub.address();
  const isLive = await until(async () => ({ ok: (await hub.live(address))?.host === host }), pause);
  if (!isLive.ok) {
    throw new Error(
      'The new version was made, but is not live. After going back by hand, Vercel waits for one Promote by hand (docs/delivery/ci-cd.md).',
    );
  }
  const works = await until(async () => {
    const wrong = await problem({ app, address, sha, target, request });
    return { ok: !wrong, wrong };
  }, pause);
  if (works.ok) return say(`${app} is live on this commit, and works.`);
  if (!before) throw new Error(`${app} doesn't work: ${works.wrong}. There is no version before it.`);
  await hub.promote(before);
  const back = await until(async () => ({ ok: (await hub.live(address))?.id === before }), pause);
  throw new Error(
    `${app} doesn't work: ${works.wrong}. ${back.ok ? 'The version before is live again.' : 'The version before is NOT back yet: put it back by hand.'}`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [mode, made = '', before = ''] = process.argv.slice(2);
  const { VERCEL_PROJECT_ID, VERCEL_ORG_ID, VERCEL_TOKEN, APP, GITHUB_SHA, TARGET } = process.env;
  try {
    const hub = vercel({ project: VERCEL_PROJECT_ID, team: VERCEL_ORG_ID, token: VERCEL_TOKEN });
    if (mode === 'now') console.log((await hub.live(await hub.address()))?.id ?? '');
    else if (mode === 'check') await check({ hub, app: APP, sha: GITHUB_SHA, target: TARGET, made, before });
    else throw new Error('Say `now` or `check`');
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
