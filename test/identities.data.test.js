// The identities table: which provider account belongs to which user. The database itself keeps it one to one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openTestDatabase, countRows } = require('./helpers');
const { createData } = require('../src/data');

async function setup() {
  const db = await openTestDatabase();
  const data = createData(db);
  const ana = await data.users.create({ email: 'ana@demo.test', name: 'Ана', passwordHash: 'x', role: 'student' });
  const boris = await data.users.create({ email: 'boris@demo.test', name: 'Борис', passwordHash: 'x', role: 'student' });
  return { db, data, ana, boris };
}
const rows = (db) => countRows(db, 'identities');

test('AC-8 a linked provider account finds its user, and an unknown one finds nobody', async () => {
  const { data, ana } = await setup();
  await data.identities.link(ana, 'google', 'g-1');
  assert.deepEqual(await data.identities.findUser('google', 'g-1'), { id: ana, email: 'ana@demo.test', name: 'Ана', role: 'student' });
  assert.equal(await data.identities.findUser('google', 'g-2'), undefined);
  assert.equal(await data.identities.findUser('other', 'g-1'), undefined, 'the provider is part of the key');
});

test('AC-8 the provider account linked to a user is found by the user', async () => {
  const { data, ana, boris } = await setup();
  assert.equal(await data.identities.subjectOf(ana, 'google'), undefined);
  await data.identities.link(ana, 'google', 'g-1');
  assert.equal(await data.identities.subjectOf(ana, 'google'), 'g-1');
  assert.equal(await data.identities.subjectOf(boris, 'google'), undefined);
});

test('AC-8 one provider account belongs to one user, and one user has one account at a provider: the second link adds nothing', async () => {
  const { db, data, ana, boris } = await setup();
  await data.identities.link(ana, 'google', 'g-1');
  await data.identities.link(boris, 'google', 'g-1');
  await data.identities.link(ana, 'google', 'g-2');
  assert.equal(await rows(db), 1);
  assert.equal((await data.identities.findUser('google', 'g-1')).id, ana);
});

test('deleting a user deletes their links', async () => {
  const { db, data, ana } = await setup();
  await data.identities.link(ana, 'google', 'g-1');
  await db.query('DELETE FROM users WHERE id = $1', [ana]);
  assert.equal(await rows(db), 0);
});
