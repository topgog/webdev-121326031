// The two health questions: live asks nothing, ready asks the database once and never says why it failed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHealthService } = require('../src/services/health');

const ready = (ping, timeoutMs) => createHealthService({ health: { ping }, timeoutMs }).ready();

test('live answers ok and asks the database nothing', () => {
  let asked = 0;
  const service = createHealthService({ health: { ping: async () => (asked += 1) } });
  assert.deepEqual(service.live(), { status: 'ok' });
  assert.equal(asked, 0);
});

test('ready says ok when the database answers', async () => {
  assert.deepEqual(await ready(async () => {}), { status: 'ok', database: 'ok' });
});

test('ready says down when the database fails, and the reason goes to the log, not to the answer', async (context) => {
  const logged = [];
  context.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
  const answer = await ready(async () => {
    throw new Error('connect ECONNREFUSED 10.0.0.5:5432');
  });
  assert.deepEqual(answer, { status: 'unavailable', database: 'down' });
  assert.equal(logged.length, 1);
  assert.match(logged[0], /ECONNREFUSED/);
});

test('ready says down when the database does not answer in time, and does not wait for it', async (context) => {
  const logged = [];
  context.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
  const started = Date.now();
  const answer = await ready(() => new Promise(() => {}), 40); // never answers
  assert.deepEqual(answer, { status: 'unavailable', database: 'down' });
  assert.ok(Date.now() - started < 1000);
  assert.match(logged[0], /no answer within 40 ms/);
});

test('a database that answers late, after the limit, is not an unhandled error', async (context) => {
  context.mock.method(console, 'error', () => {});
  const answer = await ready(() => new Promise((_, reject) => setTimeout(() => reject(new Error('late')), 80)), 20);
  assert.equal(answer.database, 'down');
  await new Promise((resolve) => setTimeout(resolve, 120)); // the late failure arrives; the test runner would report it if nobody handled it
});

test('ready logs the reasons inside an error that has no message of its own', async (context) => {
  const logged = [];
  context.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
  await ready(async () => {
    throw new AggregateError([new Error('connect ECONNREFUSED ::1:5433'), new Error('connect ECONNREFUSED 127.0.0.1:5433')]);
  });
  assert.match(logged[0], /ECONNREFUSED ::1:5433; connect ECONNREFUSED 127\.0\.0\.1:5433/);
});
