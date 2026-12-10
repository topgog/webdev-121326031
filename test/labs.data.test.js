// The labs and workstations tables: a name that is taken is refused by the database itself, not by a check that could lose a race.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openTestDatabase, countRows } = require('./helpers');
const { createData } = require('../src/data');

const setup = async () => {
  const db = await openTestDatabase();
  return { db, data: createData(db) };
};

test('AC-7 a lab is created once: the second lab with the same name gets null and no row', async () => {
  const { db, data } = await setup();
  const id = await data.labs.create('Лаборатория 1');
  assert.equal(typeof id, 'number');
  assert.equal(await data.labs.create('Лаборатория 1'), null);
  assert.equal(await countRows(db, 'labs'), 1);
  assert.equal(typeof (await data.labs.create('Лаборатория 2')), 'number');
});

test('AC-7 a workstation name is unique inside a lab, not across labs', async () => {
  const { db, data } = await setup();
  const one = await data.labs.create('Лаборатория 1');
  const two = await data.labs.create('Лаборатория 2');
  assert.equal(typeof (await data.labs.addWorkstation(one, 'PC-01')), 'number');
  assert.equal(await data.labs.addWorkstation(one, 'PC-01'), null);
  assert.equal(typeof (await data.labs.addWorkstation(two, 'PC-01')), 'number');
  assert.equal(await countRows(db, 'workstations'), 2);
});

test('AC-7 two requests for the same new name at the same moment: exactly one creates it', async () => {
  const { db, data } = await setup();
  const ids = await Promise.all([data.labs.create('Лаборатория 1'), data.labs.create('Лаборатория 1')]);
  assert.equal(ids.filter((id) => id === null).length, 1);
  assert.equal(await countRows(db, 'labs'), 1);
});

test('findById gives the id and the name of a lab, and undefined for an unknown one', async () => {
  const { data } = await setup();
  const id = await data.labs.create('Лаборатория 1');
  assert.deepEqual(await data.labs.findById(id), { id, name: 'Лаборатория 1' });
  assert.equal(await data.labs.findById(id + 1), undefined);
});

test('the list gives each lab with its workstation count, ordered by name', async () => {
  const { data } = await setup();
  const b = await data.labs.create('Б');
  const a = await data.labs.create('А');
  await data.labs.addWorkstation(b, 'PC-01');
  await data.labs.addWorkstation(b, 'PC-02');
  assert.deepEqual(await data.labs.listWithWorkstationCount(), [
    { id: a, name: 'А', workstations: 0 },
    { id: b, name: 'Б', workstations: 2 },
  ]);
});

test('names are ordered by their characters, the same on every database server: capitals before small letters', async () => {
  const { data } = await setup();
  for (const name of ['a lab', 'B lab', 'A lab', 'b lab']) await data.labs.create(name);
  assert.deepEqual((await data.labs.listWithWorkstationCount()).map((lab) => lab.name), ['A lab', 'B lab', 'a lab', 'b lab']);
});
