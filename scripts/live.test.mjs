import assert from 'node:assert/strict';
import { test } from 'node:test';

import { check, madeHost, now, vercel } from './live.mjs';

const VERSIONS = { old: 'app-old-team.vercel.app', new: 'app-new-team.vercel.app' };
const ADDRESS = 'app.example.test';
const good = (version) => ({ status: 200, body: { status: 'ok', version, environment: 'staging' } });
const bad = (status) => ({ status, body: { status: 'unavailable', environment: 'staging' } });

/** A made-up Vercel with one project, and the app itself. Any address that isn't known here is a mistake. */
function world({
  live = 'new',
  app = 'api',
  domains,
  newVersion = good('abc'),
  oldVersion = good('xyz'),
  ...more
} = {}) {
  const w = { live, calls: [], promoted: [], hiccups: [], newVersion, oldVersion, ...more };
  domains ??= [
    { name: 'www.example.test', verified: true, redirect: ADDRESS },
    { name: 'branch.example.test', verified: true, redirect: null, gitBranch: 'x' },
    { name: 'custom.example.test', verified: true, redirect: null, customEnvironmentId: 'env_x' },
    { name: 'waiting.example.test', verified: false, redirect: null },
    { name: ADDRESS, verified: true, redirect: null, gitBranch: null },
  ];
  const answer = ({ status, body }) => ({ status, ok: status < 400, json: async () => body });
  const request = async (address, options = {}) => {
    const { origin, pathname, search } = new URL(address);
    const what = `${options.method ?? 'GET'} ${origin}${pathname}`;
    w.calls.push({ what, search, options });
    const hiccup = w.hiccups.findIndex((h) => what.includes(h));
    if (hiccup >= 0) {
      w.hiccups.splice(hiccup, 1);
      throw new TypeError('fetch failed');
    }
    const health = app === 'api' ? '/v1/health' : '/api/v1/health';
    switch (what) {
      case 'GET https://api.vercel.com/v9/projects/prj/domains':
        return answer({ status: 200, body: { domains } });
      case `GET https://api.vercel.com/v13/deployments/${ADDRESS}`:
        return answer(
          w.live ? { status: 200, body: { id: w.live, url: VERSIONS[w.live], uid: '-' } } : { status: 404, body: {} },
        );
      case 'POST https://api.vercel.com/v10/projects/prj/promote/old':
      case 'POST https://api.vercel.com/v10/projects/prj/promote/new': {
        const id = pathname.split('/').at(-1);
        w.promoted.push(id);
        if (!w.stuck) w.live = id;
        return answer({ status: 201 });
      }
      case `GET https://${ADDRESS}/`:
        if (app !== 'api') return answer((w.live === 'new' && w.page) || { status: 200 });
        break;
      case `GET https://${ADDRESS}${health}`:
        return answer(w.live === 'new' ? w.newVersion : w.oldVersion);
      default:
    }
    throw new Error(`nobody should ask ${what}`);
  };
  w.hub = vercel({ project: 'prj', team: 'team', token: 'secret', request });
  w.say = [];
  let passed = 0;
  w.time = { pause: async (ms) => (passed += ms), clock: () => passed };
  const shared = { hub: w.hub, app, target: 'staging', request, time: w.time };
  const made = `Building\nhttps://${VERSIONS.new}\n`;
  w.check = (extra) => check({ ...shared, sha: 'abc', made, before: 'old works', say: (t) => w.say.push(t), ...extra });
  w.now = () => now(shared);
  return w;
}

test('a version that works stays, for the API and for an app', async () => {
  for (const app of ['api', 'web']) {
    const w = world({ app });
    await w.check();
    assert.deepEqual([w.promoted, w.live, w.say.length], [[], 'new', 1]);
  }
});

test("a version that doesn't work is replaced by the one before, and the run stops", async () => {
  const elsewhere = { status: 200, body: { ...good('abc').body, environment: 'production' } };
  for (const newVersion of [bad(500), bad(503), good('another'), elsewhere, { status: 200, body: null }]) {
    const w = world({ newVersion });
    await assert.rejects(w.check(), /^Error: api: .* The version before is live again, and works\.$/);
    assert.deepEqual([w.promoted, w.live], [['old'], 'old']);
  }
});

test('an app needs its first page and the API behind it, and a redirect to the sign-in is a page', async () => {
  await world({ app: 'web', page: { status: 307 } }).check();
  await assert.rejects(world({ app: 'web', page: { status: 500 } }).check(), /first page answers 500/);
  await assert.rejects(world({ app: 'web', newVersion: bad(502) }).check(), /health check answers 502/);
});

test('one failed request changes nothing: a good version stays, a broken one goes', async () => {
  for (const hiccup of ['/domains', '/v13/', ADDRESS]) {
    const fine = world({ hiccups: [hiccup, hiccup] });
    await fine.check();
    assert.deepEqual(fine.promoted, []);
  }
  for (const hiccup of ['/domains', '/v13/', '/promote/']) {
    const broken = world({ newVersion: bad(500), hiccups: [hiccup, hiccup] });
    await assert.rejects(broken.check(), /The version before is live again, and works/);
    assert.equal(broken.live, 'old');
  }
});

test('it says so when the version before did not come back', async () => {
  const stuck = world({ newVersion: bad(500), stuck: true });
  await assert.rejects(
    stuck.check(),
    /health check answers 500.* The version before is NOT live: Vercel still shows another version/,
  );
});

test('the new version stays when the one before is no better, and the apps after it get theirs', async () => {
  // It didn't work before the deployment: nothing is tried.
  const already = world({ newVersion: bad(503), oldVersion: bad(503) });
  await already.check({ before: "old doesn't work" });
  assert.match(already.say[0], /^::warning::api: .*503.* didn't work either, so the new one stays/);
  assert.deepEqual([already.promoted, already.live], [[], 'new']);
  // It worked before, and doesn't now: the cause is somewhere else.
  const since = world({ newVersion: bad(503), oldVersion: bad(503) });
  await since.check();
  assert.match(since.say[0], /^::warning::.* doesn't work now either, so the new one is live again/);
  assert.deepEqual([since.promoted, since.live], [['old', 'new'], 'new']);
});

test('the new version stays when the pipeline is not let in, and the apps after it get theirs', async () => {
  for (const status of [401, 403, 429]) {
    for (const w of [world({ newVersion: bad(status) }), world({ app: 'web', page: { status } })]) {
      await w.check();
      assert.match(w.say[0], /^::warning::.* isn't let in.* It stays live/);
      assert.deepEqual([w.promoted, w.live, w.say.length], [[], 'new', 1]);
    }
  }
});

test('the version before stays when the pipeline is not let in after going back', async () => {
  const w = world({ newVersion: bad(500), oldVersion: bad(429) });
  await assert.rejects(w.check(), /The version before is live again\. The pipeline isn't let in/);
  assert.deepEqual([w.promoted, w.live], [['old'], 'old']);
});

test('what somebody made live by hand meanwhile stays, before going back and after it', async () => {
  VERSIONS.hand = 'app-hand-team.vercel.app';
  for (const [when, promoted] of [
    ['new', []],
    ['old', ['old']],
  ]) {
    const w = world({ newVersion: bad(503), oldVersion: bad(503) });
    const { pause } = w.time;
    w.time.pause = async (ms) => {
      if (w.live === when) w.live = 'hand';
      return pause(ms);
    };
    await assert.rejects(w.check(), /somebody made another version live meanwhile, and that one stays/);
    assert.deepEqual([w.promoted, w.live], [promoted, 'hand']);
  }
});

test('a version that was made but is not live stops the run, and nothing is changed', async () => {
  for (const made of [`https://${VERSIONS.new}`, 'The build failed']) {
    const w = world({ live: 'old' });
    await assert.rejects(w.check({ made }), /isn't live: another version is live/);
    assert.deepEqual(w.promoted, []);
  }
});

test("a new version whose address Vercel didn't say is looked at like any other", async () => {
  const works = world();
  await works.check({ made: '' });
  assert.equal(works.say.length, 1);
  const broken = world({ newVersion: bad(500) });
  await assert.rejects(broken.check({ made: '' }), /The version before is live again, and works/);
});

test('before the deployment it says what is live, and whether that works', async () => {
  assert.equal(await world({ live: 'old' }).now(), 'old works');
  assert.equal(await world({ live: 'old', oldVersion: bad(503) }).now(), "old doesn't work");
  assert.equal(await world({ live: 'old', hiccups: ['/domains', '/v13/', ADDRESS] }).now(), 'old works');
  const unknown = world({ live: 'old', hiccups: Array(20).fill('/v13/') });
  await assert.rejects(unknown.now(), /^Error: Nothing was deployed: .*TypeError/);
});

test('the first version of all: nothing is live before it, and there is nothing to go back to', async () => {
  assert.equal(await world({ live: null }).now(), '');
  assert.equal(await world({ domains: [] }).now(), '');
  const w = world({ newVersion: bad(500) });
  await assert.rejects(w.check({ before: '' }), /no version before it/);
  assert.deepEqual(w.promoted, []);
});

test('it ends in time when nothing answers', async () => {
  const w = world({ newVersion: bad(500) });
  let asked = 0;
  const slow = async () => {
    asked += 1;
    await w.time.pause(40_000);
    throw new DOMException('too late', 'TimeoutError');
  };
  await assert.rejects(w.check({ request: slow, before: '' }), /no good answer \(TimeoutError\)/);
  assert.equal(asked, 2);
});

test('two addresses are one too many: nobody can say which one people use', async () => {
  const two = [ADDRESS, 'other.example.test'].map((name) => ({ name, verified: true, redirect: null }));
  await assert.rejects(world({ domains: two }).hub.address(), /more than one address/);
});

test('the address of the new version is the last one that Vercel printed', () => {
  assert.equal(madeHost('https://a-1.vercel.app https://b-2.vercel.app\n'), 'b-2.vercel.app');
  assert.equal(madeHost('nothing'), null);
});

test('the token goes to Vercel only, never along with a redirect, and is in no message', async () => {
  const w = world({ app: 'web', newVersion: bad(500), stuck: true });
  await assert.rejects(w.check(), (error) => !error.message.includes('secret'));
  for (const { what, search, options } of w.calls) {
    const toVercel = what.includes(' https://api.vercel.com/');
    assert.equal(options.headers?.Authorization, toVercel ? 'Bearer secret' : undefined);
    assert.equal(options.redirect, toVercel ? 'error' : 'manual');
    assert.equal(search, toVercel ? '?teamId=team' : '');
  }
});
