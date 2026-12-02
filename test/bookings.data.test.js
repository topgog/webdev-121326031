// The SQL behind slice 2: the bookings table, its UNIQUE constraint and the atomic insert.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../src/data/db');
const { createData } = require('../src/data');

let db;
let data;
let ana;
let boris;
let pcA1;
let pcA2;
let pcB1;

beforeEach(() => {
  db = openDatabase(':memory:');
  data = createData(db);
  ana = data.users.create({ email: 'ana@demo.test', name: 'Ана', passwordHash: 'x', role: 'student' });
  boris = data.users.create({ email: 'boris@demo.test', name: 'Борис', passwordHash: 'x', role: 'student' });
  const labA = data.labs.create('Лаборатория А');
  const labB = data.labs.create('Лаборатория Б');
  pcA1 = data.labs.addWorkstation(labA, 'PC-01');
  pcA2 = data.labs.addWorkstation(labA, 'PC-02');
  pcB1 = data.labs.addWorkstation(labB, 'PC-01');
});

const TODAY = '2026-12-01';
const book = (userId, workstationId, day, block, limit = 3) =>
  data.bookings.insertWithinLimit({ userId, workstationId, day, block, today: TODAY, limit });
const rows = () => db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n;

test('AC-2 a free slot is inserted and comes back in the list with the workstation and lab names', () => {
  const result = book(ana, pcA1, '2026-12-03', 2);
  assert.equal(result.status, 'created');
  assert.deepEqual(data.bookings.listUpcomingByUser(ana, TODAY), [
    { id: result.id, day: '2026-12-03', block: 2, workstationId: pcA1, workstation: 'PC-01', lab: 'Лаборатория А' },
  ]);
});

test('AC-3 the same workstation, day and block cannot be inserted twice, whoever asks', () => {
  assert.equal(book(ana, pcA1, '2026-12-03', 2).status, 'created');
  assert.equal(book(boris, pcA1, '2026-12-03', 2).status, 'taken');
  assert.equal(book(ana, pcA1, '2026-12-03', 2).status, 'taken');
  assert.equal(rows(), 1);
});

test('AC-3 a different block, day or workstation is not a conflict', () => {
  assert.equal(book(ana, pcA1, '2026-12-03', 2).status, 'created');
  assert.equal(book(boris, pcA1, '2026-12-03', 3).status, 'created');
  assert.equal(book(boris, pcA1, '2026-12-04', 2).status, 'created');
  assert.equal(book(boris, pcA2, '2026-12-03', 2).status, 'created');
  assert.equal(book(boris, pcB1, '2026-12-03', 2).status, 'limit', 'boris is at three now');
  assert.equal(rows(), 4);
});

test('AC-4 the insert refuses a fourth upcoming booking and leaves three rows', () => {
  for (const block of [1, 2, 3]) assert.equal(book(ana, pcA1, '2026-12-03', block).status, 'created');
  assert.equal(book(ana, pcA2, '2026-12-05', 1).status, 'limit');
  assert.equal(rows(), 3);
});

test('AC-4 only today and later count as upcoming; yesterday does not', () => {
  for (const block of [1, 2, 3]) book(ana, pcA1, '2026-11-30', block);
  assert.equal(data.bookings.listUpcomingByUser(ana, TODAY).length, 0);
  assert.equal(book(ana, pcA2, TODAY, 1).status, 'created', 'three old rows do not block a new booking');
  assert.deepEqual(data.bookings.listUpcomingByUser(ana, TODAY).map((b) => b.day), [TODAY]);
});

test('the list is for one user only and is ordered by day, then block', () => {
  book(ana, pcA1, '2026-12-04', 1);
  book(ana, pcA1, '2026-12-03', 5);
  book(ana, pcA1, '2026-12-03', 2);
  book(boris, pcA2, '2026-12-03', 1);
  assert.deepEqual(data.bookings.listUpcomingByUser(ana, TODAY).map((b) => `${b.day}/${b.block}`), ['2026-12-03/2', '2026-12-03/5', '2026-12-04/1']);
});

test('AC-5 a booking can be found and removed, and its slot is free again', () => {
  const { id } = book(ana, pcA1, '2026-12-03', 2);
  assert.deepEqual(data.bookings.findById(id), { id, user_id: ana, workstation_id: pcA1, day: '2026-12-03', block: 2 });
  data.bookings.remove(id);
  assert.equal(data.bookings.findById(id), undefined);
  assert.equal(book(boris, pcA1, '2026-12-03', 2).status, 'created');
});

test('a failed insert (no such workstation) is rolled back and the connection stays usable', () => {
  assert.throws(() => book(ana, 9999, '2026-12-03', 2), /FOREIGN KEY/);
  assert.equal(rows(), 0);
  assert.equal(book(ana, pcA1, '2026-12-03', 2).status, 'created', 'no transaction was left open');
});

test('the database itself refuses a block outside 1-6', () => {
  assert.throws(() => book(ana, pcA1, '2026-12-03', 7), /CHECK/);
  assert.throws(() => book(ana, pcA1, '2026-12-03', 0), /CHECK/);
});

test('deleting a workstation or a user deletes their bookings', () => {
  book(ana, pcA1, '2026-12-03', 1);
  book(boris, pcA2, '2026-12-03', 1);
  db.prepare('DELETE FROM workstations WHERE id = ?').run(pcA1);
  assert.equal(rows(), 1);
  db.prepare('DELETE FROM users WHERE id = ?').run(boris);
  assert.equal(rows(), 0);
});

test('workstations: findById names the lab, listAll is ordered by lab then name, an unknown id is undefined', () => {
  assert.deepEqual(data.workstations.findById(pcB1), { id: pcB1, name: 'PC-01', lab: 'Лаборатория Б' });
  assert.equal(data.workstations.findById(9999), undefined);
  assert.deepEqual(data.workstations.listAll().map((w) => `${w.lab}/${w.name}`), ['Лаборатория А/PC-01', 'Лаборатория А/PC-02', 'Лаборатория Б/PC-01']);
});

test('AC-1 takenOn lists the taken workstation-and-block pairs of one day, for everybody, and nothing from other days', () => {
  book(ana, pcA1, '2026-12-03', 2);
  book(boris, pcB1, '2026-12-03', 5);
  book(ana, pcA2, '2026-12-04', 1);
  const byBlock = (a, b) => a.block - b.block;
  assert.deepEqual(data.bookings.takenOn('2026-12-03').sort(byBlock), [
    { workstationId: pcA1, block: 2 },
    { workstationId: pcB1, block: 5 },
  ]);
  assert.deepEqual(data.bookings.takenOn('2026-12-09'), []);
});
