const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../src/data/db');
const { createData } = require('../src/data');
const { createLabsService } = require('../src/services/labs');

const student = { id: 1, email: 'ana@demo.test', name: 'Ана', role: 'student' };

function setup() {
  const data = createData(openDatabase(':memory:'));
  return { data, service: createLabsService({ labs: data.labs }) };
}

test('listing the labs needs a signed-in user', () => {
  const { service } = setup();
  assert.throws(() => service.listLabs(null), (error) => error.code === 'unauthenticated');
  assert.throws(() => service.listLabs(undefined), (error) => error.code === 'unauthenticated');
});

test('a signed-in user sees every lab with its number of workstations, in name order', () => {
  const { data, service } = setup();
  const b = data.labs.create('Б лаборатория');
  const a = data.labs.create('А лаборатория');
  data.labs.addWorkstation(a, 'PC-01');
  data.labs.addWorkstation(a, 'PC-02');
  data.labs.addWorkstation(b, 'PC-01');
  assert.deepEqual(service.listLabs(student), [
    { id: a, name: 'А лаборатория', workstations: 2 },
    { id: b, name: 'Б лаборатория', workstations: 1 },
  ]);
});

test('a lab with no workstations is listed with 0, and no labs is an empty list', () => {
  const { data, service } = setup();
  assert.deepEqual(service.listLabs(student), []);
  data.labs.create('Празна');
  assert.equal(service.listLabs(student)[0].workstations, 0);
});

// Slice 5: staff add labs and workstations (AC-7).
const staff = { id: 3, email: 'staff@demo.test', name: 'Служител', role: 'staff' };
const counts = (data) => ({
  labs: data.labs.listWithWorkstationCount().length,
  workstations: data.labs.listWithWorkstationCount().reduce((sum, lab) => sum + lab.workstations, 0),
});

test('AC-7 staff add a lab, and it is listed with no workstations', () => {
  const { service } = setup();
  const lab = service.addLab(staff, { name: 'Лаборатория 1' });
  assert.deepEqual(lab, { id: lab.id, name: 'Лаборатория 1', workstations: 0 });
  assert.deepEqual(service.listLabs(staff), [lab]);
});

test('AC-7 staff add a workstation to a lab, and the lab counts it', () => {
  const { service } = setup();
  const lab = service.addLab(staff, { name: 'Лаборатория 1' });
  const station = service.addWorkstation(staff, lab.id, { name: 'PC-01' });
  assert.deepEqual(station, { id: station.id, name: 'PC-01', labId: lab.id, lab: 'Лаборатория 1' });
  assert.equal(service.listLabs(staff)[0].workstations, 1);
});

test('AC-7 a student is forbidden from adding a lab or a workstation, and nothing changes', () => {
  const { data, service } = setup();
  const lab = service.addLab(staff, { name: 'Лаборатория 1' });
  const before = counts(data);
  assert.throws(() => service.addLab(student, { name: 'Моя' }), (error) => error.code === 'forbidden');
  assert.throws(() => service.addWorkstation(student, lab.id, { name: 'PC-01' }), (error) => error.code === 'forbidden');
  assert.deepEqual(counts(data), before);
});

test('AC-7 a student is told "forbidden" before anything else: not even a missing lab or a bad name is revealed', () => {
  const { service } = setup();
  assert.throws(() => service.addWorkstation(student, 9999, { name: '' }), (error) => error.code === 'forbidden');
  assert.throws(() => service.addLab(student, { name: '' }), (error) => error.code === 'forbidden');
});

test('AC-7 a visitor who is not signed in is unauthenticated, and nothing changes', () => {
  const { data, service } = setup();
  assert.throws(() => service.addLab(null, { name: 'Моя' }), (error) => error.code === 'unauthenticated');
  assert.throws(() => service.addWorkstation(undefined, 1, { name: 'PC-01' }), (error) => error.code === 'unauthenticated');
  assert.deepEqual(counts(data), { labs: 0, workstations: 0 });
});

test('AC-7 a name is text of 1 to 60 characters once trimmed; a longer, empty or non-text name is invalid_input', () => {
  const { data, service } = setup();
  const lab = service.addLab(staff, { name: '  Лаборатория 1  ' });
  assert.equal(lab.name, 'Лаборатория 1');
  for (const name of ['', '   ', 'x'.repeat(61), undefined, null, 7, ['a'], { a: 1 }]) {
    assert.throws(() => service.addLab(staff, { name }), (error) => error.code === 'invalid_input', JSON.stringify(name));
    assert.throws(() => service.addWorkstation(staff, lab.id, { name }), (error) => error.code === 'invalid_input', JSON.stringify(name));
  }
  assert.throws(() => service.addLab(staff), (error) => error.code === 'invalid_input');
  assert.throws(() => service.addWorkstation(staff, lab.id), (error) => error.code === 'invalid_input');
  assert.deepEqual(counts(data), { labs: 1, workstations: 0 });
  assert.doesNotThrow(() => service.addWorkstation(staff, lab.id, { name: 'x'.repeat(60) }));
});

test('AC-7 a lab name that is taken is invalid_input and names the lab; no second row', () => {
  const { data, service } = setup();
  service.addLab(staff, { name: 'Лаборатория 1' });
  assert.throws(
    () => service.addLab(staff, { name: ' Лаборатория 1 ' }),
    (error) => error.code === 'invalid_input' && error.message.includes('Лаборатория 1'),
  );
  assert.equal(counts(data).labs, 1);
});

test('AC-7 a workstation name is taken only inside its own lab', () => {
  const { data, service } = setup();
  const one = service.addLab(staff, { name: 'Лаборатория 1' });
  const two = service.addLab(staff, { name: 'Лаборатория 2' });
  service.addWorkstation(staff, one.id, { name: 'PC-01' });
  assert.throws(
    () => service.addWorkstation(staff, one.id, { name: 'PC-01' }),
    (error) => error.code === 'invalid_input' && error.message.includes('Лаборатория 1'),
  );
  assert.doesNotThrow(() => service.addWorkstation(staff, two.id, { name: 'PC-01' }));
  assert.equal(counts(data).workstations, 2);
});

test('AC-7 a lab that does not exist, or an id that is not a whole number, is not_found', () => {
  const { data, service } = setup();
  for (const id of [9999, 0, -1, 1.5, NaN, '1', undefined, null]) {
    assert.throws(() => service.addWorkstation(staff, id, { name: 'PC-01' }), (error) => error.code === 'not_found', String(id));
  }
  assert.deepEqual(counts(data), { labs: 0, workstations: 0 });
});
