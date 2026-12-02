// The labs and workstations tables: a name that is taken is refused by the database itself, not by a check that could lose a race.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../src/data/db');
const { createData } = require('../src/data');

const setup = () => {
  const db = openDatabase(':memory:');
  return { db, data: createData(db) };
};
const rows = (db, table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test('AC-7 a lab is created once: the second lab with the same name gets null and no row', () => {
  const { db, data } = setup();
  const id = data.labs.create('Лаборатория 1');
  assert.equal(typeof id, 'number');
  assert.equal(data.labs.create('Лаборатория 1'), null);
  assert.equal(rows(db, 'labs'), 1);
  assert.equal(typeof data.labs.create('Лаборатория 2'), 'number');
});

test('AC-7 a workstation name is unique inside a lab, not across labs', () => {
  const { db, data } = setup();
  const one = data.labs.create('Лаборатория 1');
  const two = data.labs.create('Лаборатория 2');
  assert.equal(typeof data.labs.addWorkstation(one, 'PC-01'), 'number');
  assert.equal(data.labs.addWorkstation(one, 'PC-01'), null);
  assert.equal(typeof data.labs.addWorkstation(two, 'PC-01'), 'number');
  assert.equal(rows(db, 'workstations'), 2);
});

test('findById gives the id and the name of a lab, and undefined for an unknown one', () => {
  const { data } = setup();
  const id = data.labs.create('Лаборатория 1');
  assert.deepEqual(data.labs.findById(id), { id, name: 'Лаборатория 1' });
  assert.equal(data.labs.findById(id + 1), undefined);
});
