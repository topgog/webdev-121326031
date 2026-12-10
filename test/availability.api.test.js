// GET /api/availability through HTTP: the grid of free and taken blocks for one day.
// The fake clock in helpers.js says it is 2026-11-19 in Sofia.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, addUser, signIn, countRows } = require('./helpers');

let t;
let ana;
let boris;
let pcA1;
let pcA2;

before(async () => {
  t = await startApp();
  await addUser(t.data, { email: 'ana@demo.test', password: 'ana-password', name: 'Ана' });
  await addUser(t.data, { email: 'boris@demo.test', password: 'boris-password', name: 'Борис' });
  const lab = await t.data.labs.create('Лаборатория А');
  pcA1 = await t.data.labs.addWorkstation(lab, 'PC-01');
  pcA2 = await t.data.labs.addWorkstation(lab, 'PC-02');
  ana = await signIn(t.base, 'ana@demo.test', 'ana-password');
  boris = await signIn(t.base, 'boris@demo.test', 'boris-password');
});
after(() => t.close());
beforeEach(() => t.db.query('DELETE FROM bookings'));

const rows = () => countRows(t.db, 'bookings');
const grid = (cookie, query) => fetch(`${t.base}/api/availability${query}`, { headers: cookie ? { Cookie: cookie } : {} });
const book = (cookie, workstationId, day, block) =>
  fetch(`${t.base}/api/bookings`, {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ workstationId, day, block }),
  });

test('AC-1 a signed-in student picks a day and sees every workstation with each block free or taken', async () => {
  const response = await grid(ana, '?day=2026-11-20');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.day, '2026-11-20');
  assert.deepEqual(body.workstations.map((w) => w.workstation), ['PC-01', 'PC-02']);
  for (const w of body.workstations) {
    assert.deepEqual(w.blocks.map((b) => b.block), [1, 2, 3, 4, 5, 6]);
    assert.ok(w.blocks.every((b) => b.free));
  }
});

test('AC-1 a block that one student booked is taken in the grid of another student, and the other blocks stay free', async () => {
  assert.equal((await book(ana, pcA1, '2026-11-20', 2)).status, 201);

  const body = await (await grid(boris, '?day=2026-11-20')).json();
  const pc1 = body.workstations.find((w) => w.workstationId === pcA1);
  const pc2 = body.workstations.find((w) => w.workstationId === pcA2);
  assert.deepEqual(pc1.blocks.filter((b) => !b.free).map((b) => b.block), [2]);
  assert.ok(pc2.blocks.every((b) => b.free));
});

test('AC-15 without signing in the grid answers 401 and nothing changes', async () => {
  const response = await grid(null, '?day=2026-11-20');
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, 'unauthenticated');
  assert.equal((await grid('sid=not-a-real-session', '?day=2026-11-20')).status, 401);
  assert.equal(await rows(), 0);
});

test('AC-15 a missing, malformed, repeated or past day answers 422 and nothing changes', async () => {
  for (const query of ['', '?day=', '?day=2026-13-01', '?day=2026-02-30', '?day=tomorrow', '?day=2026-11-20&day=2026-11-21', '?day=2026-11-18']) {
    const response = await grid(ana, query);
    assert.equal(response.status, 422, query);
    assert.equal((await response.json()).error.code, 'invalid_input');
  }
  assert.equal(await rows(), 0);
});

test('AC-15 today is still shown', async () => {
  assert.equal((await grid(ana, '?day=2026-11-19')).status, 200);
});
