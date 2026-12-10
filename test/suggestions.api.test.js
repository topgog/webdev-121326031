// POST /api/suggestions through HTTP, with a fake model client: the network is never used.
// The fake clock in helpers.js says it is 2026-11-19 in Sofia.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, addUser, signIn, countRows } = require('./helpers');

let t;
let ana;
let pcA1;
let pcA2;
let asked = 0;
let behave; // what the fake model does in the current test

before(async () => {
  const client = { suggest: async (request) => { asked += 1; return behave(request); } };
  t = await startApp({ suggestClient: client });
  await addUser(t.data, { email: 'ana@demo.test', password: 'ana-password', name: 'Ана' });
  const lab = await t.data.labs.create('Лаборатория А');
  pcA1 = await t.data.labs.addWorkstation(lab, 'PC-01');
  pcA2 = await t.data.labs.addWorkstation(lab, 'PC-02');
  ana = await signIn(t.base, 'ana@demo.test', 'ana-password');
});
after(() => t.close());
beforeEach(async () => {
  await t.db.query('DELETE FROM bookings');
  asked = 0;
  behave = async () => ({ workstationId: pcA2, block: 4 });
});

const rows = () => countRows(t.db, 'bookings');
const suggest = (cookie, body, raw) =>
  fetch(`${t.base}/api/suggestions`, {
    method: 'POST',
    headers: { ...(cookie ? { Cookie: cookie } : {}), 'Content-Type': 'application/json' },
    body: raw ?? JSON.stringify(body),
  });

test('AC-17 the answer of the model is the suggestion, with the lab, the workstation, the day and the block', async () => {
  const response = await suggest(ana, { sentence: 'тиха машина, четвъртък следобед', day: '2026-11-20' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    suggestion: { workstationId: pcA2, workstation: 'PC-02', lab: 'Лаборатория А', block: 4, day: '2026-11-20' },
    source: 'model',
  });
});

test('AC-17 a model that fails, or points at a slot that is taken, gives the earliest free block as a marked fallback', async () => {
  behave = async () => { throw Object.assign(new Error('limit'), { status: 429 }); };
  const limited = await (await suggest(ana, { sentence: 'тиха машина', day: '2026-11-20' })).json();
  assert.deepEqual([limited.source, limited.reason, limited.suggestion.workstationId, limited.suggestion.block], ['fallback', 'rate_limited', pcA1, 1]);

  const booked = await fetch(`${t.base}/api/bookings`, {
    method: 'POST',
    headers: { Cookie: ana, 'Content-Type': 'application/json' },
    body: JSON.stringify({ workstationId: pcA1, day: '2026-11-20', block: 1 }),
  });
  assert.equal(booked.status, 201);
  behave = async () => ({ workstationId: pcA1, block: 1 });
  const taken = await (await suggest(ana, { sentence: 'първия блок', day: '2026-11-20' })).json();
  assert.deepEqual([taken.source, taken.reason, taken.suggestion.workstationId, taken.suggestion.block], ['fallback', 'invalid_answer', pcA2, 1]);
});

test('AC-18 asking for a suggestion adds no booking, and the suggestion is not in the list of bookings', async () => {
  const before = await rows();
  assert.equal((await suggest(ana, { sentence: 'тиха машина', day: '2026-11-20' })).status, 200);
  assert.equal(await rows(), before);
  const mine = await (await fetch(`${t.base}/api/bookings`, { headers: { Cookie: ana } })).json();
  assert.deepEqual(mine.bookings, []);
});

test('AC-16 without signing in the suggestion answers 401, the model is not asked and nothing changes', async () => {
  const response = await suggest(null, { sentence: 'тиха машина', day: '2026-11-20' });
  assert.equal(response.status, 401);
  assert.equal((await suggest('sid=not-a-real-session', { sentence: 'тиха машина', day: '2026-11-20' })).status, 401);
  assert.equal(asked, 0);
  assert.equal(await rows(), 0);
});

test('AC-16 an empty or too long sentence, a missing, malformed or past day answers 422, the model is not asked', async () => {
  const bodies = [
    { sentence: '', day: '2026-11-20' },
    { sentence: '   ', day: '2026-11-20' },
    { day: '2026-11-20' },
    { sentence: 'а'.repeat(301), day: '2026-11-20' },
    { sentence: 'тиха машина' },
    { sentence: 'тиха машина', day: '2026-13-01' },
    { sentence: 'тиха машина', day: '2026-11-18' },
    {},
  ];
  for (const body of bodies) {
    const response = await suggest(ana, body);
    assert.equal(response.status, 422, JSON.stringify(body).slice(0, 60));
    assert.equal((await response.json()).error.code, 'invalid_input');
  }
  assert.equal(asked, 0);
  assert.equal(await rows(), 0);
});

test('a body that is not a JSON object answers 400 and the model is not asked', async () => {
  for (const raw of ['{ not json', 'null', '42', '"text"']) assert.equal((await suggest(ana, null, raw)).status, 400, raw);
  assert.equal(asked, 0);
});

test('a day with no workstation at all answers 404 with a sentence, not an empty suggestion', async () => {
  const bare = await startApp();
  try {
    await addUser(bare.data, { email: 'eva@demo.test', password: 'eva-password', name: 'Ева' });
    const cookie = await signIn(bare.base, 'eva@demo.test', 'eva-password');
    const response = await fetch(`${bare.base}/api/suggestions`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sentence: 'тиха машина', day: '2026-11-20' }),
    });
    assert.equal(response.status, 404);
    assert.match((await response.json()).error.message, /Няма свободни места/);
  } finally {
    await bare.close();
  }
});
