// /health and /health/ready through HTTP, with a real PostgreSQL behind them.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('./helpers');

let t;
before(async () => {
  t = await startApp();
});
after(() => t.close());

const get = (path, headers = {}) => fetch(`${t.base}${path}`, { headers });

test('GET /health answers 200 ok, as JSON, without a sign-in and without being cached', async () => {
  const response = await get('/health');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/json/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('GET /health needs no cookie and does not look at one: a made-up session changes nothing', async () => {
  const response = await get('/health', { Cookie: 'sid=not-a-real-token' });
  assert.equal(response.status, 200);
});

test('GET /health does not ask the database anything: it still says ok while the database is failing', async (context) => {
  context.mock.method(t.data.health, 'ping', async () => {
    throw new Error('the database is on fire');
  });
  assert.equal((await get('/health')).status, 200);
  assert.equal(t.data.health.ping.mock.callCount(), 0);
});

test('GET /health/ready answers 200 when the database answers', async () => {
  const response = await get('/health/ready');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', database: 'ok' });
});

test('GET /health/ready answers 503 when the database fails, and the body says nothing about why', async (context) => {
  context.mock.method(console, 'error', () => {});
  context.mock.method(t.data.health, 'ping', async () => {
    throw new Error('password authentication failed for user "neondb_owner" at ep-secret-host.neon.tech');
  });
  const response = await get('/health/ready');
  assert.equal(response.status, 503);
  const text = await response.text();
  assert.deepEqual(JSON.parse(text), { status: 'unavailable', database: 'down' });
  assert.doesNotMatch(text, /neondb_owner|neon\.tech|password/);
});

test('with the database really gone: /health/ready is 503, /health is still 200, and a request that needs the database is a 500 sentence', async (context) => {
  context.mock.method(console, 'error', () => {});
  const own = await startApp();
  try {
    await own.db.end(); // the pool is closed, as when the database is out of reach
    const ready = await fetch(`${own.base}/health/ready`);
    assert.equal(ready.status, 503);
    // with a cookie too: the platform's question must not need a session lookup, which would need the database
    assert.equal((await fetch(`${own.base}/health`, { headers: { Cookie: 'sid=some-token' } })).status, 200);

    const needsDatabase = await fetch(`${own.base}/api/labs`, { headers: { Cookie: 'sid=some-token' } });
    assert.equal(needsDatabase.status, 500);
    const text = await needsDatabase.text();
    assert.equal(JSON.parse(text).error.code, 'internal');
    assert.doesNotMatch(text, /pool|Error|at .*\.js|node_modules/);
  } finally {
    await own.close();
  }
});
