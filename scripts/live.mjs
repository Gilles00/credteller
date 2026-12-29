// For the pipeline (.github/workflows/deploy.yml), around the deployment of one app:
//   node scripts/live.mjs now                      prints the version that is live, and whether it works: `<id> works`
//   node scripts/live.mjs check <made> <before>    looks whether the version just made is live and works
// <made> is what `vercel deploy` printed, and <before> what `now` printed. A new version that doesn't work is replaced by the
// one before, but only when that one is better: otherwise the new version stays, with a warning, because the cause is
// somewhere else.
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const TRIES = 8;
const PAUSE = 5000;
const PATIENCE = 8000; // for one answer
const LIMIT = 75_000; // for all tries together, so that the whole check ends long before the job's 20 minutes
const TIME = { pause: sleep, clock: Date.now };

/** The new version's own address: the last one that Vercel printed. */
export function madeHost(printed) {
  return [...printed.matchAll(/https:\/\/([a-z0-9-]+\.vercel\.app)\b/g)].at(-1)?.[1] ?? null;
}

/** What may be said about an error in a public log: our own words, or only its name. */
const reason = (error) => (error.name === 'Error' ? error.message : error.name);

/** What Vercel knows about one project. `request` is fetch, or a made-up one in a test. */
export function vercel({ project, team, token, request = fetch }) {
  const call = async (method, path) => {
    const response = await request(`https://api.vercel.com${path}?teamId=${encodeURIComponent(team)}`, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(PATIENCE),
    });
    if (response.status === 404 && method === 'GET') return null;
    if (!response.ok) throw new Error(`Vercel answered ${response.status}`);
    return response.json().catch(() => null);
  };
  return {
    /** The one address of the project, or null when it has none yet. With two, nobody can say which one people use. */
    async address() {
      const { domains = [] } = (await call('GET', `/v9/projects/${project}/domains`)) ?? {};
      const own = domains.filter((d) => d.verified && !d.redirect && !d.gitBranch && !d.customEnvironmentId);
      if (own.length > 1) throw new Error('this project has more than one address: let the others redirect to one');
      return own[0]?.name ?? null;
    },
    async live(address) {
      const version = await call('GET', `/v13/deployments/${address}`);
      return version && { id: version.id, host: version.url };
    },
    promote: (id) => call('POST', `/v10/projects/${project}/promote/${id}`),
  };
}

// Answers that say something about who asks, and nothing about the version.
const REFUSED = [401, 403, 429];

/** Null when the app works, or what is wrong. `unsure` when the pipeline isn't let in. Without a `sha` every version is good. */
async function problem({ app, address, sha, target, request }) {
  const get = (path) =>
    request(`https://${address}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(PATIENCE) });
  if (app !== 'api') {
    const page = await get('/');
    if (page.status >= 400)
      return { what: `the first page answers ${page.status}`, unsure: REFUSED.includes(page.status) };
  }
  const health = await get(app === 'api' ? '/v1/health' : '/api/v1/health');
  const said = await health.json().catch(() => null);
  if (health.status !== 200 || said?.status !== 'ok')
    return { what: `the health check answers ${health.status}`, unsure: REFUSED.includes(health.status) };
  if (said.environment !== target) return { what: 'the health check is of another environment' };
  if (sha && said.version !== sha) return { what: 'the API that answers is another version' };
  return null;
}

/** Tries until `wrong` finds nothing wrong. Gives null then, or what was wrong the last time. No answer is wrong too. */
async function until(wrong, { pause, clock }) {
  const start = clock();
  let last = null;
  for (let i = 0; i < TRIES && clock() - start < LIMIT; i += 1) {
    if (i > 0) await pause(PAUSE);
    last = await wrong().catch((error) => ({ what: `no good answer (${reason(error)})` }));
    if (!last) return null;
    if (last.final) break;
  }
  return last;
}

const BY_HAND = { what: 'somebody made another version live meanwhile, and that one stays', final: true };

/** Makes version `id` live instead of `from`, and gives null when it is. Asking twice for the same version does no harm. */
const makeLive = ({ hub, address, id, from, time }) =>
  until(async () => {
    const live = await hub.live(address);
    if (live?.id === id) return null;
    if (live && live.id !== from) return BY_HAND;
    await hub.promote(id);
    return { what: 'Vercel still shows another version' };
  }, time);

/** What `now` prints. */
export async function now({ hub, app, target, request = fetch, time = TIME }) {
  let version = null;
  let address = null;
  const unknown = await until(async () => {
    address = await hub.address();
    version = address && (await hub.live(address));
    return null;
  }, time);
  if (unknown) throw new Error(`Nothing was deployed: it isn't known which version is live, ${unknown.what}.`);
  if (!version) return '';
  const wrong = await until(() => problem({ app, address, target, request }), time);
  return `${version.id} ${wrong ? "doesn't work" : 'works'}`;
}

/** Throws when the version just made isn't live, or had to make room for the one before. */
export async function check({ hub, app, sha, target, made, before, request = fetch, time = TIME, say = console.log }) {
  const [beforeId, ...how] = before.split(' ');
  const host = madeHost(made);
  let address;
  let version;
  const notLive = await until(async () => {
    address = await hub.address();
    version = address && (await hub.live(address));
    // Without an address from Vercel (its answer got lost), a version that wasn't live before is the new one.
    const isNew = version && (host ? version.host === host : version.id !== beforeId);
    return isNew ? null : { what: version ? 'another version is live' : 'nothing is live' };
  }, time);
  if (notLive) {
    throw new Error(
      `The new version of ${app} isn't live: ${notLive.what}. Did its build fail? After going back by hand, Vercel waits for one Promote by hand (docs/delivery/ci-cd.md).`,
    );
  }

  const wrong = await until(() => problem({ app, address, sha, target, request }), time);
  if (!wrong) return say(`${app} is live on this commit, and works.`);
  const stop = (end) => new Error(`${app}: ${wrong.what}. ${end}`);
  // The new version stays, and the apps after it are deployed too. The job `check` at the end says whether everything works.
  const goOn = (end) => say(`::warning::${app}: ${wrong.what}. ${end}`);
  if (wrong.unsure)
    return goOn("The pipeline isn't let in to see whether the new version works. It stays live: look yourself.");
  if (!beforeId) throw stop('There is no version before it.');
  if (how.join(' ') !== 'works') return goOn("The version before didn't work either, so the new one stays live.");

  const notBack = await makeLive({ hub, address, id: beforeId, from: version.id, time });
  if (notBack) throw stop(`The version before is NOT live: ${notBack.what}. Look which one should be.`);
  const still = await until(() => problem({ app, address, target, request }), time);
  if (!still) throw stop('The version before is live again, and works.');
  if (still.unsure)
    throw stop("The version before is live again. The pipeline isn't let in to see whether it works: look yourself.");
  const notForward = await makeLive({ hub, address, id: version.id, from: beforeId, time });
  if (notForward)
    throw stop(
      `The version before doesn't work now either. The new one is NOT live: ${notForward.what}. Look which one should be.`,
    );
  return goOn(
    "The version before doesn't work now either, so the new one is live again. Look at the API, its database and the settings.",
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [mode, made = '', before = ''] = process.argv.slice(2);
  const { VERCEL_PROJECT_ID, VERCEL_ORG_ID, VERCEL_TOKEN, APP: app, GITHUB_SHA: sha, TARGET: target } = process.env;
  try {
    const hub = vercel({ project: VERCEL_PROJECT_ID, team: VERCEL_ORG_ID, token: VERCEL_TOKEN });
    if (mode === 'now') console.log(await now({ hub, app, target }));
    else if (mode === 'check') await check({ hub, app, sha, target, made, before });
    else throw new Error('Say `now` or `check`');
  } catch (error) {
    console.error(`::error::${reason(error)}`);
    process.exitCode = 1;
  }
}
