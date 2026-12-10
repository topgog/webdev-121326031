// Slice 2 through HTTP: the status codes of POST/GET/DELETE /api/bookings and GET /api/workstations.
// The fake clock in helpers.js says it is 2026-11-19 in Sofia.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, addUser, signIn, countRows } = require('./helpers');

let t;
let ana;
let boris;
let pcA1;
let pcA2;
let pcB1;

before(async () => {
  t = await startApp();
  await addUser(t.data, { email: 'ana@demo.test', password: 'ana-password', name: 'Ана' });
  await addUser(t.data, { email: 'boris@demo.test', password: 'boris-password', name: 'Борис' });
  const labA = await t.data.labs.create('Лаборатория А');
  const labB = await t.data.labs.create('Лаборатория Б');
  pcA1 = await t.data.labs.addWorkstation(labA, 'PC-01');
  pcA2 = await t.data.labs.addWorkstation(labA, 'PC-02');
  pcB1 = await t.data.labs.addWorkstation(labB, 'PC-01');
  ana = await signIn(t.base, 'ana@demo.test', 'ana-password');
  boris = await signIn(t.base, 'boris@demo.test', 'boris-password');
});
after(() => t.close());
beforeEach(() => t.db.query('DELETE FROM bookings'));

const rows = () => countRows(t.db, 'bookings');
const call = (cookie, method, path, body) =>
  fetch(`${t.base}${path}`, {
    method,
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
const book = (cookie, workstationId, day, block) => call(cookie, 'POST', '/api/bookings', { workstationId, day, block });

test('AC-2 POST /api/bookings answers 201, adds a row, and the booking is in GET /api/bookings', async () => {
  const response = await book(ana, pcA1, '2026-11-20', 2);
  assert.equal(response.status, 201);
  const { booking } = await response.json();
  assert.equal(booking.workstation, 'PC-01');
  assert.equal(await rows(), 1);

  const list = await (await call(ana, 'GET', '/api/bookings')).json();
  assert.deepEqual(list.bookings.map((b) => [b.id, b.day, b.block, b.workstation, b.lab]), [[booking.id, '2026-11-20', 2, 'PC-01', 'Лаборатория А']]);
  assert.deepEqual((await (await call(boris, 'GET', '/api/bookings')).json()).bookings, [], 'Boris does not see Ana\'s booking');
});

test('AC-3 a taken slot answers 409 with a sentence that names the workstation, and no row is added', async () => {
  assert.equal((await book(ana, pcA1, '2026-11-20', 2)).status, 201);
  const response = await book(boris, pcA1, '2026-11-20', 2);
  assert.equal(response.status, 409);
  const { error } = await response.json();
  assert.equal(error.code, 'slot_taken');
  assert.match(error.message, /PC-01/);
  assert.equal(await rows(), 1);
});

test('AC-3 two requests for the same slot at the same moment: exactly one 201 and one 409', async () => {
  const statuses = (await Promise.all([book(ana, pcB1, '2026-11-21', 4), book(boris, pcB1, '2026-11-21', 4)])).map((r) => r.status);
  assert.deepEqual(statuses.sort(), [201, 409]);
  assert.equal(await rows(), 1);
});

test('AC-4 a fourth upcoming booking answers 409 and the student keeps three rows', async () => {
  for (const block of [1, 2, 3]) assert.equal((await book(ana, pcA1, '2026-11-20', block)).status, 201);
  const response = await book(ana, pcA2, '2026-11-22', 1);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'limit_reached');
  assert.equal((await t.db.query('SELECT COUNT(*)::int AS n FROM bookings WHERE user_id = 1')).rows[0].n, 3);
});

test('AC-5 DELETE /api/bookings/:id answers 204, the booking leaves the list and the block is free for others', async () => {
  const { booking } = await (await book(ana, pcA1, '2026-11-20', 2)).json();
  assert.equal((await call(ana, 'DELETE', `/api/bookings/${booking.id}`)).status, 204);
  assert.deepEqual((await (await call(ana, 'GET', '/api/bookings')).json()).bookings, []);
  assert.equal(await rows(), 0);
  assert.equal((await book(boris, pcA1, '2026-11-20', 2)).status, 201);
});

test('AC-6 cancelling somebody else\'s booking answers 403 and the row stays', async () => {
  const { booking } = await (await book(ana, pcA1, '2026-11-20', 2)).json();
  const response = await call(boris, 'DELETE', `/api/bookings/${booking.id}`);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, 'forbidden');
  assert.equal(await rows(), 1);
});

test('AC-12 without signing in, every bookings endpoint answers 401 and nothing changes', async () => {
  const { booking } = await (await book(ana, pcA1, '2026-11-20', 2)).json();
  assert.equal((await book(null, pcA2, '2026-11-20', 2)).status, 401);
  assert.equal((await call(null, 'DELETE', `/api/bookings/${booking.id}`)).status, 401);
  assert.equal((await call(null, 'GET', '/api/bookings')).status, 401);
  assert.equal((await call(null, 'GET', '/api/workstations')).status, 401);
  assert.equal(await rows(), 1);
});

test('AC-12 a cookie that is not a real session is treated as signed out', async () => {
  assert.equal((await book('sid=not-a-real-token', pcA1, '2026-11-20', 2)).status, 401);
  assert.equal(await rows(), 0);
});

test('AC-13 a day in the past, a block outside 1-6 or a malformed body answers 422 and adds no row', async () => {
  assert.equal((await book(ana, pcA1, '2026-11-18', 2)).status, 422);
  assert.equal((await book(ana, pcA1, '2026-11-20', 7)).status, 422);
  assert.equal((await book(ana, pcA1, '2026-11-20', 0)).status, 422);
  assert.equal((await book(ana, pcA1, '2026-13-01', 2)).status, 422);
  assert.equal((await call(ana, 'POST', '/api/bookings', {})).status, 422);
  assert.equal((await call(ana, 'POST', '/api/bookings')).status, 422, 'no body at all');
  const text = await fetch(`${t.base}/api/bookings`, { method: 'POST', headers: { Cookie: ana, 'Content-Type': 'text/plain' }, body: 'workstationId=1' });
  assert.equal(text.status, 422, 'only JSON is accepted');
  assert.equal(await rows(), 0);
});

test('AC-13 today is still bookable', async () => {
  assert.equal((await book(ana, pcA1, '2026-11-19', 1)).status, 201);
});

test('AC-14 an unknown workstation answers 404, and so does cancelling an unknown booking', async () => {
  assert.equal((await book(ana, 9999, '2026-11-20', 2)).status, 404);
  assert.equal((await call(ana, 'DELETE', '/api/bookings/9999')).status, 404);
  assert.equal((await call(ana, 'DELETE', '/api/bookings/abc')).status, 404);
  assert.equal(await rows(), 0);
});

test('GET /api/workstations lists every workstation with its lab, for a signed-in student', async () => {
  const response = await call(ana, 'GET', '/api/workstations');
  assert.equal(response.status, 200);
  const { workstations } = await response.json();
  assert.deepEqual(workstations.map((w) => `${w.lab}/${w.name}`), ['Лаборатория А/PC-01', 'Лаборатория А/PC-02', 'Лаборатория Б/PC-01']);
  assert.ok(workstations.every((w) => Number.isInteger(w.id)));
});
