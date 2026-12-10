const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openTestDatabase } = require('./helpers');
const { createData } = require('../src/data');
const { createLabsService } = require('../src/services/labs');

const student = { id: 1, email: 'ana@demo.test', name: 'Ана', role: 'student' };

async function setup() {
  const data = createData(await openTestDatabase());
  return { data, service: createLabsService({ labs: data.labs }) };
}

test('listing the labs needs a signed-in user', async () => {
  const { service } = await setup();
  await assert.rejects(() => service.listLabs(null), (error) => error.code === 'unauthenticated');
  await assert.rejects(() => service.listLabs(undefined), (error) => error.code === 'unauthenticated');
});

test('a signed-in user sees every lab with its number of workstations, in name order', async () => {
  const { data, service } = await setup();
  const b = await data.labs.create('Б лаборатория');
  const a = await data.labs.create('А лаборатория');
  await data.labs.addWorkstation(a, 'PC-01');
  await data.labs.addWorkstation(a, 'PC-02');
  await data.labs.addWorkstation(b, 'PC-01');
  assert.deepEqual(await service.listLabs(student), [
    { id: a, name: 'А лаборатория', workstations: 2 },
    { id: b, name: 'Б лаборатория', workstations: 1 },
  ]);
});

test('a lab with no workstations is listed with 0, and no labs is an empty list', async () => {
  const { data, service } = await setup();
  assert.deepEqual(await service.listLabs(student), []);
  await data.labs.create('Празна');
  assert.equal((await service.listLabs(student))[0].workstations, 0);
});

// Slice 5: staff add labs and workstations (AC-7).
const staff = { id: 3, email: 'staff@demo.test', name: 'Служител', role: 'staff' };
const counts = async (data) => {
  const list = await data.labs.listWithWorkstationCount();
  return { labs: list.length, workstations: list.reduce((sum, lab) => sum + lab.workstations, 0) };
};

test('AC-7 staff add a lab, and it is listed with no workstations', async () => {
  const { service } = await setup();
  const lab = await service.addLab(staff, { name: 'Лаборатория 1' });
  assert.deepEqual(lab, { id: lab.id, name: 'Лаборатория 1', workstations: 0 });
  assert.deepEqual(await service.listLabs(staff), [lab]);
});

test('AC-7 staff add a workstation to a lab, and the lab counts it', async () => {
  const { service } = await setup();
  const lab = await service.addLab(staff, { name: 'Лаборатория 1' });
  const station = await service.addWorkstation(staff, lab.id, { name: 'PC-01' });
  assert.deepEqual(station, { id: station.id, name: 'PC-01', labId: lab.id, lab: 'Лаборатория 1' });
  assert.equal((await service.listLabs(staff))[0].workstations, 1);
});

test('AC-7 a student is forbidden from adding a lab or a workstation, and nothing changes', async () => {
  const { data, service } = await setup();
  const lab = await service.addLab(staff, { name: 'Лаборатория 1' });
  const before = await counts(data);
  await assert.rejects(() => service.addLab(student, { name: 'Моя' }), (error) => error.code === 'forbidden');
  await assert.rejects(() => service.addWorkstation(student, lab.id, { name: 'PC-01' }), (error) => error.code === 'forbidden');
  assert.deepEqual(await counts(data), before);
});

test('AC-7 a student is told "forbidden" before anything else: not even a missing lab or a bad name is revealed', async () => {
  const { service } = await setup();
  await assert.rejects(() => service.addWorkstation(student, 9999, { name: '' }), (error) => error.code === 'forbidden');
  await assert.rejects(() => service.addLab(student, { name: '' }), (error) => error.code === 'forbidden');
});

test('AC-7 a visitor who is not signed in is unauthenticated, and nothing changes', async () => {
  const { data, service } = await setup();
  await assert.rejects(() => service.addLab(null, { name: 'Моя' }), (error) => error.code === 'unauthenticated');
  await assert.rejects(() => service.addWorkstation(undefined, 1, { name: 'PC-01' }), (error) => error.code === 'unauthenticated');
  assert.deepEqual(await counts(data), { labs: 0, workstations: 0 });
});

test('AC-7 a name is text of 1 to 60 characters once trimmed; a longer, empty or non-text name is invalid_input, and so is a NUL character the database cannot store', async () => {
  const { data, service } = await setup();
  const lab = await service.addLab(staff, { name: '  Лаборатория 1  ' });
  assert.equal(lab.name, 'Лаборатория 1');
  for (const name of ['', '   ', 'x'.repeat(61), undefined, null, 7, ['a'], { a: 1 }, 'PC\u000001']) {
    await assert.rejects(() => service.addLab(staff, { name }), (error) => error.code === 'invalid_input', JSON.stringify(name));
    await assert.rejects(() => service.addWorkstation(staff, lab.id, { name }), (error) => error.code === 'invalid_input', JSON.stringify(name));
  }
  await assert.rejects(() => service.addLab(staff), (error) => error.code === 'invalid_input');
  await assert.rejects(() => service.addWorkstation(staff, lab.id), (error) => error.code === 'invalid_input');
  assert.deepEqual(await counts(data), { labs: 1, workstations: 0 });
  await assert.doesNotReject(() => service.addWorkstation(staff, lab.id, { name: 'x'.repeat(60) }));
});

test('AC-7 a lab name that is taken is invalid_input and names the lab; no second row', async () => {
  const { data, service } = await setup();
  await service.addLab(staff, { name: 'Лаборатория 1' });
  await assert.rejects(
    () => service.addLab(staff, { name: ' Лаборатория 1 ' }),
    (error) => error.code === 'invalid_input' && error.message.includes('Лаборатория 1'),
  );
  assert.equal((await counts(data)).labs, 1);
});

test('AC-7 a workstation name is taken only inside its own lab', async () => {
  const { data, service } = await setup();
  const one = await service.addLab(staff, { name: 'Лаборатория 1' });
  const two = await service.addLab(staff, { name: 'Лаборатория 2' });
  await service.addWorkstation(staff, one.id, { name: 'PC-01' });
  await assert.rejects(
    () => service.addWorkstation(staff, one.id, { name: 'PC-01' }),
    (error) => error.code === 'invalid_input' && error.message.includes('Лаборатория 1'),
  );
  await assert.doesNotReject(() => service.addWorkstation(staff, two.id, { name: 'PC-01' }));
  assert.equal((await counts(data)).workstations, 2);
});

test('AC-7 a lab that does not exist, or an id that is not a whole number, is not_found', async () => {
  const { data, service } = await setup();
  // 2147483648 is one more than the database can hold as an id: a question it cannot answer, not an error to show.
  for (const id of [9999, 0, -1, 1.5, NaN, '1', undefined, null, 2147483648, 1e21, Number.MAX_SAFE_INTEGER]) {
    await assert.rejects(() => service.addWorkstation(staff, id, { name: 'PC-01' }), (error) => error.code === 'not_found', String(id));
  }
  assert.deepEqual(await counts(data), { labs: 0, workstations: 0 });
});
