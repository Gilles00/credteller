import assert from 'node:assert/strict';
import { test } from 'node:test';

import { check, madeHost, problem, vercel } from './live.mjs';

const answer = (status, body) => ({ status, ok: status < 400, json: async () => body });
const good = { status: 'ok', version: 'abc', environment: 'staging' };
const made = 'Building\nhttps://app-new-team.vercel.app\n';

/** A made-up Vercel: `versions` by id, one of them live. */
function hubWith(live, versions = { old: 'app-old-team.vercel.app', new: 'app-new-team.vercel.app' }) {
  const hub = {
    promoted: [],
    address: async () => 'app.example.test',
    live: async () => ({ id: live, host: versions[live] }),
    promote: async (id) => {
      hub.promoted.push(id);
      live = id;
    },
  };
  return hub;
}
const run = (hub, health, extra = {}) =>
  check({
    hub,
    app: 'api',
    sha: 'abc',
    target: 'staging',
    made,
    before: 'old',
    request: async () => health,
    pause: async () => {},
    say: () => {},
    ...extra,
  });

test('a version that works stays', async () => {
  const hub = hubWith('new');
  await run(hub, answer(200, good));
  assert.deepEqual(hub.promoted, []);
});

test("a version that doesn't work is replaced by the one before, and the run stops", async () => {
  for (const health of [
    answer(500, {}),
    answer(503, { ...good, status: 'unavailable' }),
    answer(200, { ...good, version: 'xyz' }),
    answer(200, { ...good, environment: 'production' }),
  ]) {
    const hub = hubWith('new');
    await assert.rejects(run(hub, health), /doesn't work: .* The version before is live again\.$/);
    assert.deepEqual(hub.promoted, ['old']);
  }
});

test('a slow start is not a mistake', async () => {
  let asked = 0;
  const hub = hubWith('new');
  await run(hub, null, { request: async () => ((asked += 1) < 4 ? answer(503, {}) : answer(200, good)) });
  assert.deepEqual(hub.promoted, []);
});

test('a version that was made but is not live stops the run, and nothing is changed', async () => {
  const hub = hubWith('old');
  await assert.rejects(run(hub, answer(200, good)), /is not live/);
  assert.deepEqual(hub.promoted, []);
});

test('the first version of all has nothing to go back to', async () => {
  const hub = hubWith('new');
  await assert.rejects(run(hub, answer(500, {}), { before: '' }), /no version before it/);
  assert.deepEqual(hub.promoted, []);
});

test('it says so when the version before did not come back', async () => {
  const hub = { ...hubWith('new'), promote: async () => {} };
  await assert.rejects(run(hub, answer(500, {})), /NOT back yet/);
});

test('an app needs its first page and the API behind it', async () => {
  const ask = (pages) =>
    problem({
      app: 'web',
      address: 'a.example.test',
      sha: 'abc',
      target: 'staging',
      request: async (url) => pages[new URL(url).pathname],
    });
  assert.equal(await ask({ '/': answer(200), '/api/v1/health': answer(200, good) }), null);
  assert.equal(await ask({ '/': answer(307), '/api/v1/health': answer(200, good) }), null);
  assert.match(await ask({ '/': answer(500), '/api/v1/health': answer(200, good) }), /first page answers 500/);
  assert.match(await ask({ '/': answer(200), '/api/v1/health': answer(502, {}) }), /health check answers 502/);
});

test('no answer at all is a problem, not a crash', async () => {
  const request = async () => {
    throw new TypeError('fetch failed');
  };
  assert.equal(await problem({ app: 'api', address: 'a.example.test', request }), 'no answer (TypeError)');
});

test('the address is the last one that Vercel printed', () => {
  assert.equal(madeHost('https://a-1.vercel.app https://b-2.vercel.app\n'), 'b-2.vercel.app');
  assert.equal(madeHost('nothing'), null);
});

test('the token goes to Vercel only, and is in no error', async () => {
  const asked = [];
  const hub = vercel({
    project: 'p',
    team: 't',
    token: 'secret',
    request: async (url, { headers }) => {
      asked.push([new URL(url).origin, headers.Authorization]);
      return answer(url.includes('/domains') ? 200 : 403, {
        domains: [
          { name: 'old.example.test', redirect: 'x', verified: true },
          { name: 'app.example.test', redirect: null, verified: true },
        ],
      });
    },
  });
  assert.equal(await hub.address(), 'app.example.test');
  await assert.rejects(
    hub.promote('old'),
    (error) => /answered 403/.test(error.message) && !/secret/.test(error.message),
  );
  assert.deepEqual([...new Set(asked.map(String))], ['https://api.vercel.com,Bearer secret']);
});
