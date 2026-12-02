// The identities table: which provider account belongs to which user. The database itself keeps it one to one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../src/data/db');
const { createData } = require('../src/data');

function setup() {
  const db = openDatabase(':memory:');
  const data = createData(db);
  const ana = data.users.create({ email: 'ana@demo.test', name: 'Ана', passwordHash: 'x', role: 'student' });
  const boris = data.users.create({ email: 'boris@demo.test', name: 'Борис', passwordHash: 'x', role: 'student' });
  return { db, data, ana, boris };
}
const rows = (db) => db.prepare('SELECT COUNT(*) AS n FROM identities').get().n;

test('AC-8 a linked provider account finds its user, and an unknown one finds nobody', () => {
  const { data, ana } = setup();
  data.identities.link(ana, 'google', 'g-1');
  assert.deepEqual(data.identities.findUser('google', 'g-1'), { id: ana, email: 'ana@demo.test', name: 'Ана', role: 'student' });
  assert.equal(data.identities.findUser('google', 'g-2'), undefined);
  assert.equal(data.identities.findUser('other', 'g-1'), undefined, 'the provider is part of the key');
});

test('AC-8 the provider account linked to a user is found by the user', () => {
  const { data, ana, boris } = setup();
  assert.equal(data.identities.subjectOf(ana, 'google'), undefined);
  data.identities.link(ana, 'google', 'g-1');
  assert.equal(data.identities.subjectOf(ana, 'google'), 'g-1');
  assert.equal(data.identities.subjectOf(boris, 'google'), undefined);
});

test('AC-8 one provider account belongs to one user, and one user has one account at a provider: the second link adds nothing', () => {
  const { db, data, ana, boris } = setup();
  data.identities.link(ana, 'google', 'g-1');
  data.identities.link(boris, 'google', 'g-1');
  data.identities.link(ana, 'google', 'g-2');
  assert.equal(rows(db), 1);
  assert.equal(data.identities.findUser('google', 'g-1').id, ana);
});

test('deleting a user deletes their links', () => {
  const { db, data, ana } = setup();
  data.identities.link(ana, 'google', 'g-1');
  db.prepare('DELETE FROM users WHERE id = ?').run(ana);
  assert.equal(rows(db), 0);
});
