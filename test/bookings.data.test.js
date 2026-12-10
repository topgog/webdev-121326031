// The SQL behind slice 2: the bookings table, its UNIQUE constraint and the atomic insert.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openTestDatabase, countRows } = require('./helpers');
const { createData } = require('../src/data');

let db;
let data;
let ana;
let boris;
let pcA1;
let pcA2;
let pcB1;

beforeEach(async () => {
  db = await openTestDatabase();
  data = createData(db);
  ana = await data.users.create({ email: 'ana@demo.test', name: 'Ана', passwordHash: 'x', role: 'student' });
  boris = await data.users.create({ email: 'boris@demo.test', name: 'Борис', passwordHash: 'x', role: 'student' });
  const labA = await data.labs.create('Лаборатория А');
  const labB = await data.labs.create('Лаборатория Б');
  pcA1 = await data.labs.addWorkstation(labA, 'PC-01');
  pcA2 = await data.labs.addWorkstation(labA, 'PC-02');
  pcB1 = await data.labs.addWorkstation(labB, 'PC-01');
});

const TODAY = '2026-12-01';
const book = (userId, workstationId, day, block, limit = 3) =>
  data.bookings.insertWithinLimit({ userId, workstationId, day, block, today: TODAY, limit });
const statusOf = async (promise) => (await promise).status;
const rows = () => countRows(db, 'bookings');

test('AC-2 a free slot is inserted and comes back in the list with the workstation and lab names', async () => {
  const result = await book(ana, pcA1, '2026-12-03', 2);
  assert.equal(result.status, 'created');
  assert.deepEqual(await data.bookings.listUpcomingByUser(ana, TODAY), [
    { id: result.id, day: '2026-12-03', block: 2, workstationId: pcA1, workstation: 'PC-01', lab: 'Лаборатория А' },
  ]);
});

test('AC-3 the same workstation, day and block cannot be inserted twice, whoever asks', async () => {
  assert.equal(await statusOf(book(ana, pcA1, '2026-12-03', 2)), 'created');
  assert.equal(await statusOf(book(boris, pcA1, '2026-12-03', 2)), 'taken');
  assert.equal(await statusOf(book(ana, pcA1, '2026-12-03', 2)), 'taken');
  assert.equal(await rows(), 1);
});

test('AC-3 a different block, day or workstation is not a conflict', async () => {
  assert.equal(await statusOf(book(ana, pcA1, '2026-12-03', 2)), 'created');
  assert.equal(await statusOf(book(boris, pcA1, '2026-12-03', 3)), 'created');
  assert.equal(await statusOf(book(boris, pcA1, '2026-12-04', 2)), 'created');
  assert.equal(await statusOf(book(boris, pcA2, '2026-12-03', 2)), 'created');
  assert.equal(await statusOf(book(boris, pcB1, '2026-12-03', 2)), 'limit', 'boris is at three now');
  assert.equal(await rows(), 4);
});

test('AC-3 two people who want the same slot at the same moment: exactly one gets it', async () => {
  const results = await Promise.all([book(ana, pcA1, '2026-12-03', 2), book(boris, pcA1, '2026-12-03', 2)]);
  assert.deepEqual(results.map((r) => r.status).sort(), ['created', 'taken']);
  assert.equal(await rows(), 1);
});

test('AC-4 the insert refuses a fourth upcoming booking and leaves three rows', async () => {
  for (const block of [1, 2, 3]) assert.equal(await statusOf(book(ana, pcA1, '2026-12-03', block)), 'created');
  assert.equal(await statusOf(book(ana, pcA2, '2026-12-05', 1)), 'limit');
  assert.equal(await rows(), 3);
});

test('AC-4 one person who asks for six slots at the same moment still ends with three bookings', async () => {
  const results = await Promise.all([1, 2, 3, 4, 5, 6].map((block) => book(ana, pcA1, '2026-12-03', block)));
  assert.equal(results.filter((r) => r.status === 'created').length, 3);
  assert.equal(results.filter((r) => r.status === 'limit').length, 3);
  assert.equal(await rows(), 3);
});

test('AC-4 only today and later count as upcoming; yesterday does not', async () => {
  for (const block of [1, 2, 3]) await book(ana, pcA1, '2026-11-30', block);
  assert.equal((await data.bookings.listUpcomingByUser(ana, TODAY)).length, 0);
  assert.equal(await statusOf(book(ana, pcA2, TODAY, 1)), 'created', 'three old rows do not block a new booking');
  assert.deepEqual((await data.bookings.listUpcomingByUser(ana, TODAY)).map((b) => b.day), [TODAY]);
});

test('the list is for one user only and is ordered by day, then block', async () => {
  await book(ana, pcA1, '2026-12-04', 1);
  await book(ana, pcA1, '2026-12-03', 5);
  await book(ana, pcA1, '2026-12-03', 2);
  await book(boris, pcA2, '2026-12-03', 1);
  assert.deepEqual(
    (await data.bookings.listUpcomingByUser(ana, TODAY)).map((b) => `${b.day}/${b.block}`),
    ['2026-12-03/2', '2026-12-03/5', '2026-12-04/1'],
  );
});

test('AC-5 a booking can be found and removed, and its slot is free again', async () => {
  const { id } = await book(ana, pcA1, '2026-12-03', 2);
  assert.deepEqual(await data.bookings.findById(id), { id, user_id: ana, workstation_id: pcA1, day: '2026-12-03', block: 2 });
  await data.bookings.remove(id);
  assert.equal(await data.bookings.findById(id), undefined);
  assert.equal(await statusOf(book(boris, pcA1, '2026-12-03', 2)), 'created');
});

test('a failed insert (no such workstation) is rolled back and the connection stays usable', async () => {
  await assert.rejects(book(ana, 9999, '2026-12-03', 2), /foreign key/);
  assert.equal(await rows(), 0);
  assert.equal(await statusOf(book(ana, pcA1, '2026-12-03', 2)), 'created', 'no transaction was left open');
});

test('the database itself refuses a block outside 1-6, and a day that is not written YYYY-MM-DD', async () => {
  await assert.rejects(book(ana, pcA1, '2026-12-03', 7), /check constraint/);
  await assert.rejects(book(ana, pcA1, '2026-12-03', 0), /check constraint/);
  await assert.rejects(book(ana, pcA1, '3 December', 1), /check constraint/);
});

test('deleting a workstation or a user deletes their bookings', async () => {
  await book(ana, pcA1, '2026-12-03', 1);
  await book(boris, pcA2, '2026-12-03', 1);
  await db.query('DELETE FROM workstations WHERE id = $1', [pcA1]);
  assert.equal(await rows(), 1);
  await db.query('DELETE FROM users WHERE id = $1', [boris]);
  assert.equal(await rows(), 0);
});

test('workstations: findById names the lab, listAll is ordered by lab then name, an unknown id is undefined', async () => {
  assert.deepEqual(await data.workstations.findById(pcB1), { id: pcB1, name: 'PC-01', lab: 'Лаборатория Б' });
  assert.equal(await data.workstations.findById(9999), undefined);
  assert.deepEqual(
    (await data.workstations.listAll()).map((w) => `${w.lab}/${w.name}`),
    ['Лаборатория А/PC-01', 'Лаборатория А/PC-02', 'Лаборатория Б/PC-01'],
  );
});

test('AC-1 takenOn lists the taken workstation-and-block pairs of one day, for everybody, and nothing from other days', async () => {
  await book(ana, pcA1, '2026-12-03', 2);
  await book(boris, pcB1, '2026-12-03', 5);
  await book(ana, pcA2, '2026-12-04', 1);
  const byBlock = (a, b) => a.block - b.block;
  assert.deepEqual((await data.bookings.takenOn('2026-12-03')).sort(byBlock), [
    { workstationId: pcA1, block: 2 },
    { workstationId: pcB1, block: 5 },
  ]);
  assert.deepEqual(await data.bookings.takenOn('2026-12-09'), []);
});

test('workstation and lab names are ordered by their characters, the same on every database server', async () => {
  const lab = await data.labs.create('a-lab');
  const small = await data.labs.addWorkstation(lab, 'a-pc');
  const capital = await data.labs.addWorkstation(lab, 'B-pc');
  assert.deepEqual((await data.workstations.listAll()).filter((w) => w.lab === 'a-lab').map((w) => w.name), ['B-pc', 'a-pc']);
  await book(ana, small, '2026-12-03', 1);
  await book(ana, capital, '2026-12-03', 1);
  assert.deepEqual((await data.bookings.listUpcomingByUser(ana, TODAY)).map((b) => b.workstation), ['B-pc', 'a-pc']);
});
