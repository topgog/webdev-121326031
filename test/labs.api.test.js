// POST /api/labs and POST /api/labs/:id/workstations: staff only. The table rows are what is checked, not just the status.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, addUser, signIn, countRows } = require('./helpers');

let t;
let staffCookie;
let studentCookie;

before(async () => {
  t = await startApp();
  await addUser(t.data, { email: 'staff@demo.test', password: 'staff-password', name: 'Служител', role: 'staff' });
  await addUser(t.data, { email: 'ana@demo.test', password: 'ana-password', name: 'Ана' });
  staffCookie = await signIn(t.base, 'staff@demo.test', 'staff-password');
  studentCookie = await signIn(t.base, 'ana@demo.test', 'ana-password');
});
after(() => t.close());
beforeEach(() => t.db.query('DELETE FROM labs'));

const rows = (table) => countRows(t.db, table);
const post = (path, body, cookie, raw) =>
  fetch(`${t.base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: raw ?? JSON.stringify(body),
  });

test('AC-7 staff add a lab (201) and a workstation (201), and both are in the tables and in the lists', async () => {
  const labResponse = await post('/api/labs', { name: 'Лаборатория 1' }, staffCookie);
  assert.equal(labResponse.status, 201);
  const { lab } = await labResponse.json();
  assert.equal(lab.name, 'Лаборатория 1');
  assert.equal(await rows('labs'), 1);

  const stationResponse = await post(`/api/labs/${lab.id}/workstations`, { name: 'PC-01' }, staffCookie);
  assert.equal(stationResponse.status, 201);
  assert.equal((await stationResponse.json()).workstation.name, 'PC-01');
  assert.equal(await rows('workstations'), 1);

  const listed = await (await fetch(`${t.base}/api/labs`, { headers: { Cookie: studentCookie } })).json();
  assert.deepEqual(listed.labs, [{ id: lab.id, name: 'Лаборатория 1', workstations: 1 }]);
  const stations = await (await fetch(`${t.base}/api/workstations`, { headers: { Cookie: studentCookie } })).json();
  assert.equal(stations.workstations[0].name, 'PC-01');
});

test('AC-7 a student who sends the request gets 403, and no row is added', async () => {
  const lab = await t.data.labs.create('Лаборатория 1');
  const addLab = await post('/api/labs', { name: 'Моя' }, studentCookie);
  assert.equal(addLab.status, 403);
  assert.equal((await addLab.json()).error.code, 'forbidden');
  assert.equal((await post(`/api/labs/${lab}/workstations`, { name: 'PC-01' }, studentCookie)).status, 403);
  assert.equal(await rows('labs'), 1);
  assert.equal(await rows('workstations'), 0);
});

test('AC-7 without signing in both requests answer 401, and no row is added', async () => {
  const lab = await t.data.labs.create('Лаборатория 1');
  assert.equal((await post('/api/labs', { name: 'Моя' })).status, 401);
  assert.equal((await post(`/api/labs/${lab}/workstations`, { name: 'PC-01' })).status, 401);
  assert.equal((await post('/api/labs', { name: 'Моя' }, 'sid=not-a-session')).status, 401);
  assert.equal(await rows('labs'), 1);
  assert.equal(await rows('workstations'), 0);
});

test('AC-7 a name that is empty, too long or not text answers 422 with a sentence, and no row is added', async () => {
  const lab = await t.data.labs.create('Лаборатория 1');
  for (const body of [{ name: '' }, { name: '   ' }, { name: 'x'.repeat(61) }, { name: 5 }, {}, []]) {
    const addLab = await post('/api/labs', body, staffCookie);
    assert.equal(addLab.status, 422, JSON.stringify(body));
    assert.match((await addLab.json()).error.message, /1 до 60/);
    assert.equal((await post(`/api/labs/${lab}/workstations`, body, staffCookie)).status, 422, JSON.stringify(body));
  }
  assert.equal((await post('/api/labs', undefined, staffCookie, '')).status, 422, 'no body at all');
  assert.equal(await rows('labs'), 1);
  assert.equal(await rows('workstations'), 0);
});

test('a body that is not a JSON object answers 400, and no row is added', async () => {
  assert.equal((await post('/api/labs', undefined, staffCookie, 'null')).status, 400);
  assert.equal((await post('/api/labs', undefined, staffCookie, '{broken')).status, 400);
  assert.equal(await rows('labs'), 0);
});

test('AC-7 a name that is taken answers 422 and names it; the same station name in another lab is fine', async () => {
  const one = await t.data.labs.create('Лаборатория 1');
  const two = await t.data.labs.create('Лаборатория 2');
  const again = await post('/api/labs', { name: 'Лаборатория 1' }, staffCookie);
  assert.equal(again.status, 422);
  assert.match((await again.json()).error.message, /Лаборатория 1/);

  assert.equal((await post(`/api/labs/${one}/workstations`, { name: 'PC-01' }, staffCookie)).status, 201);
  assert.equal((await post(`/api/labs/${one}/workstations`, { name: 'PC-01' }, staffCookie)).status, 422);
  assert.equal((await post(`/api/labs/${two}/workstations`, { name: 'PC-01' }, staffCookie)).status, 201);
  assert.equal(await rows('labs'), 2);
  assert.equal(await rows('workstations'), 2);
});

test('AC-7 a workstation for a lab that does not exist answers 404, whatever the id looks like', async () => {
  for (const id of ['9999', '0', 'abc', '1.5', '-1']) {
    assert.equal((await post(`/api/labs/${id}/workstations`, { name: 'PC-01' }, staffCookie)).status, 404, id);
  }
  assert.equal(await rows('workstations'), 0);
});

test('AC-7 two requests for the same new lab at the same moment: exactly one 201 and one 422', async () => {
  const [a, b] = await Promise.all([
    post('/api/labs', { name: 'Надпревара' }, staffCookie),
    post('/api/labs', { name: 'Надпревара' }, staffCookie),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 422]);
  assert.equal(await rows('labs'), 1);
});
