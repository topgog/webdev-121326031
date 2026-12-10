// The rules of src/services/bookings.js, on the real data layer with a PostgreSQL database of its own and a fake clock.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openTestDatabase, countRows } = require('./helpers');
const { createData } = require('../src/data');
const { createBookingsService } = require('../src/services/bookings');

const clock = { time: Date.UTC(2026, 11, 1, 12, 0, 0) }; // 2026-12-01 14:00 in Sofia
let db;
let data;
let service;
let ana;
let boris;
let pcA1;
let pcA2;

const student = (id, name) => ({ id, email: `${name}@demo.test`, name, role: 'student' });
const rows = () => countRows(db, 'bookings');
const rejects = (fn, code) => assert.rejects(fn, (error) => error.code === code);

beforeEach(async () => {
  clock.time = Date.UTC(2026, 11, 1, 12, 0, 0);
  db = await openTestDatabase();
  data = createData(db);
  service = createBookingsService({ bookings: data.bookings, workstations: data.workstations, now: () => clock.time });
  ana = student(await data.users.create({ email: 'ana@demo.test', name: 'ana', passwordHash: 'x', role: 'student' }), 'ana');
  boris = student(await data.users.create({ email: 'boris@demo.test', name: 'boris', passwordHash: 'x', role: 'student' }), 'boris');
  const lab = await data.labs.create('Лаборатория А');
  pcA1 = await data.labs.addWorkstation(lab, 'PC-01');
  pcA2 = await data.labs.addWorkstation(lab, 'PC-02');
});

test('AC-2 booking a free workstation returns the booking and adds one row to bookings', async () => {
  const booking = await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block: 2 });
  assert.deepEqual(booking, { id: booking.id, day: '2026-12-03', block: 2, workstationId: pcA1, workstation: 'PC-01', lab: 'Лаборатория А' });
  assert.equal(await rows(), 1);
});

test('AC-3 a slot that is already taken is a slot_taken error that names the workstation, and no row is added', async () => {
  await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block: 2 });
  await assert.rejects(
    () => service.book(boris, { workstationId: pcA1, day: '2026-12-03', block: 2 }),
    (error) => error.code === 'slot_taken' && error.message.includes('PC-01'),
  );
  assert.equal(await rows(), 1);
});

test('AC-3 the same workstation on another block or day is free', async () => {
  await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block: 2 });
  await service.book(boris, { workstationId: pcA1, day: '2026-12-03', block: 3 });
  await service.book(boris, { workstationId: pcA1, day: '2026-12-04', block: 2 });
  assert.equal(await rows(), 3);
});

test('AC-4 a fourth upcoming booking is a limit_reached error and the student keeps three rows', async () => {
  for (const block of [1, 2, 3]) await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block });
  await rejects(() => service.book(ana, { workstationId: pcA2, day: '2026-12-05', block: 1 }), 'limit_reached');
  assert.equal(await rows(), 3);
});

test('AC-4 the limit is per student: another student can still book', async () => {
  for (const block of [1, 2, 3]) await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block });
  await service.book(boris, { workstationId: pcA2, day: '2026-12-03', block: 1 });
  assert.equal(await rows(), 4);
});

test('AC-4 bookings from earlier days do not count as upcoming', async () => {
  for (const block of [1, 2, 3]) {
    await db.query('INSERT INTO bookings (user_id, workstation_id, day, block) VALUES ($1, $2, $3, $4)', [ana.id, pcA1, '2026-11-30', block]);
  }
  await service.book(ana, { workstationId: pcA2, day: '2026-12-01', block: 1 });
  assert.equal(await rows(), 4);
});

test('AC-12 a visitor who is not signed in gets unauthenticated and no row is added', async () => {
  await rejects(() => service.book(null, { workstationId: pcA1, day: '2026-12-03', block: 2 }), 'unauthenticated');
  await rejects(() => service.book(undefined, { workstationId: pcA1, day: '2026-12-03', block: 2 }), 'unauthenticated');
  assert.equal(await rows(), 0);
});

test('AC-13 a day in the past is invalid_input and no row is added', async () => {
  await rejects(() => service.book(ana, { workstationId: pcA1, day: '2026-11-30', block: 2 }), 'invalid_input');
  assert.equal(await rows(), 0);
});

test('AC-13 today is allowed, and "today" is the date in Sofia, not in UTC', async () => {
  await service.book(ana, { workstationId: pcA1, day: '2026-12-01', block: 2 });
  clock.time = Date.UTC(2026, 11, 1, 22, 30, 0); // already 00:30 on 2 December in Sofia
  await rejects(() => service.book(ana, { workstationId: pcA2, day: '2026-12-01', block: 2 }), 'invalid_input');
  await service.book(ana, { workstationId: pcA2, day: '2026-12-02', block: 2 });
  assert.equal(await rows(), 2);
});

test('AC-13 a block outside 1-6 is invalid_input, and so is a block that is not a whole number', async () => {
  for (const block of [0, 7, -1, 1.5, '2', null, undefined]) {
    await rejects(() => service.book(ana, { workstationId: pcA1, day: '2026-12-03', block }), 'invalid_input');
  }
  assert.equal(await rows(), 0);
  for (const block of [1, 6]) await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block });
  assert.equal(await rows(), 2);
});

test('AC-13 a day that is not a real calendar day is invalid_input', async () => {
  for (const day of ['2026-02-30', '2026-13-01', 'tomorrow', '2026-12-3', 20261203, null, undefined]) {
    await rejects(() => service.book(ana, { workstationId: pcA1, day, block: 2 }), 'invalid_input');
  }
  assert.equal(await rows(), 0);
});

test('AC-13 a workstation id that is not a whole number is invalid_input', async () => {
  for (const workstationId of ['1', 1.5, null, undefined]) {
    await rejects(() => service.book(ana, { workstationId, day: '2026-12-03', block: 2 }), 'invalid_input');
  }
});

test('AC-14 a workstation that does not exist is not_found and no row is added, even for an id the database cannot hold', async () => {
  for (const workstationId of [9999, 0, -1, 2147483648, 1e21, Number.MAX_SAFE_INTEGER]) {
    await rejects(() => service.book(ana, { workstationId, day: '2026-12-03', block: 2 }), 'not_found');
  }
  assert.equal(await rows(), 0);
});

test('AC-2 the booking shows up in the student\'s own list, with the workstation and lab', async () => {
  const booking = await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block: 2 });
  assert.deepEqual(await service.listMine(ana), [
    { id: booking.id, day: '2026-12-03', block: 2, workstationId: pcA1, workstation: 'PC-01', lab: 'Лаборатория А' },
  ]);
  assert.deepEqual(await service.listMine(boris), [], 'and only in hers');
});

test('AC-2 the list holds today and later, not earlier days', async () => {
  await db.query('INSERT INTO bookings (user_id, workstation_id, day, block) VALUES ($1, $2, $3, $4)', [ana.id, pcA1, '2026-11-30', 1]);
  await service.book(ana, { workstationId: pcA1, day: '2026-12-01', block: 1 });
  assert.deepEqual((await service.listMine(ana)).map((b) => b.day), ['2026-12-01']);
});

test('AC-5 cancelling your own booking removes it from the list and frees the block for others', async () => {
  const booking = await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block: 2 });
  await service.cancel(ana, booking.id);
  assert.deepEqual(await service.listMine(ana), []);
  assert.equal(await rows(), 0);
  await service.book(boris, { workstationId: pcA1, day: '2026-12-03', block: 2 });
  assert.equal(await rows(), 1);
});

test('AC-5 a cancelled booking stops counting towards the limit of three', async () => {
  const first = await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block: 1 });
  for (const block of [2, 3]) await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block });
  await service.cancel(ana, first.id);
  await service.book(ana, { workstationId: pcA2, day: '2026-12-03', block: 1 });
  assert.equal(await rows(), 3);
});

test('AC-6 cancelling somebody else\'s booking is forbidden and the row stays', async () => {
  const booking = await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block: 2 });
  await rejects(() => service.cancel(boris, booking.id), 'forbidden');
  assert.equal(await rows(), 1);
});

test('AC-6 staff have no special right to cancel in this slice: the same 403', async () => {
  const booking = await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block: 2 });
  const staff = { id: await data.users.create({ email: 'staff@demo.test', name: 'staff', passwordHash: 'x', role: 'staff' }), email: 'staff@demo.test', name: 'staff', role: 'staff' };
  await rejects(() => service.cancel(staff, booking.id), 'forbidden');
  assert.equal(await rows(), 1);
});

test('AC-12 a visitor who is not signed in cannot cancel, list or see workstations, and nothing changes', async () => {
  const booking = await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block: 2 });
  await rejects(() => service.cancel(null, booking.id), 'unauthenticated');
  await rejects(() => service.listMine(null), 'unauthenticated');
  await rejects(() => service.listWorkstations(null), 'unauthenticated');
  assert.equal(await rows(), 1);
});

test('AC-14 cancelling a booking that does not exist is not_found, whatever the id looks like', async () => {
  await rejects(() => service.cancel(ana, 9999), 'not_found');
  await rejects(() => service.cancel(ana, NaN), 'not_found');
  await rejects(() => service.cancel(ana, 1.5), 'not_found');
  await rejects(() => service.cancel(ana, undefined), 'not_found');
  for (const id of [0, -1, 2147483648, 1e21, Number.MAX_SAFE_INTEGER]) await rejects(() => service.cancel(ana, id), 'not_found');
});

test('a student sees every workstation to choose from, with the lab name, in order', async () => {
  assert.deepEqual(await service.listWorkstations(ana), [
    { id: pcA1, name: 'PC-01', lab: 'Лаборатория А' },
    { id: pcA2, name: 'PC-02', lab: 'Лаборатория А' },
  ]);
});

const blocksOf = (grid, workstationId) => grid.find((w) => w.workstationId === workstationId).blocks;
const takenBlocks = (grid, workstationId) => blocksOf(grid, workstationId).filter((b) => !b.free).map((b) => b.block);

test('AC-1 an empty day shows every workstation with blocks 1 to 6, all free, in the order of the workstation list', async () => {
  const grid = await service.listFree(ana, '2026-12-03');
  assert.deepEqual(grid.map((w) => [w.workstationId, w.workstation, w.lab]), [
    [pcA1, 'PC-01', 'Лаборатория А'],
    [pcA2, 'PC-02', 'Лаборатория А'],
  ]);
  for (const w of grid) {
    assert.deepEqual(w.blocks, [1, 2, 3, 4, 5, 6].map((block) => ({ block, free: true })));
  }
});

test('AC-1 a booked block is taken for every student, and only that workstation, block and day', async () => {
  await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block: 2 });

  const seenByBoris = await service.listFree(boris, '2026-12-03');
  assert.deepEqual(takenBlocks(seenByBoris, pcA1), [2]);
  assert.deepEqual(takenBlocks(seenByBoris, pcA2), []);
  assert.deepEqual(takenBlocks(await service.listFree(boris, '2026-12-04'), pcA1), []);
});

test('AC-1 a cancelled booking is free again in the grid', async () => {
  const booking = await service.book(ana, { workstationId: pcA1, day: '2026-12-03', block: 2 });
  await service.cancel(ana, booking.id);
  assert.deepEqual(takenBlocks(await service.listFree(boris, '2026-12-03'), pcA1), []);
});

test('AC-15 without a signed-in student the grid is unauthenticated, and nothing changes', async () => {
  await rejects(() => service.listFree(null, '2026-12-03'), 'unauthenticated');
  await rejects(() => service.listFree(undefined, 'not even a day'), 'unauthenticated');
  assert.equal(await rows(), 0);
});

test('AC-15 a day that is missing, not text, or not a real calendar day is invalid_input', async () => {
  for (const day of [undefined, null, '', 20261203, ['2026-12-03'], '03.12.2026', '2026-02-30', '2026-13-01', '2026-12-3']) {
    await rejects(() => service.listFree(ana, day), 'invalid_input');
  }
  assert.equal(await rows(), 0);
});

test('AC-15 a day in the past is invalid_input, and today is still shown', async () => {
  await rejects(() => service.listFree(ana, '2026-11-30'), 'invalid_input');
  assert.equal((await service.listFree(ana, '2026-12-01')).length, 2);
});
