const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openTestDatabase, countRows } = require('./helpers');
const { createData } = require('../src/data');
const { createAccountsService } = require('../src/services/accounts');
const { verifyPassword } = require('../src/services/password');

async function setup() {
  const db = await openTestDatabase();
  const data = createData(db);
  return { db, data, accounts: createAccountsService({ users: data.users }) };
}

const valid = { email: 'Georgi@Example.com ', name: ' Георги ', role: 'staff' };

test('an account is made with a random password, stored only as a hash, and the email in lower case', async () => {
  const { data, accounts } = await setup();
  const made = await accounts.create(valid);
  assert.deepEqual({ ...made, password: undefined }, { email: 'georgi@example.com', name: 'Георги', role: 'staff', password: undefined });
  assert.ok(made.password.length >= 12);
  const row = await data.users.findByEmail('georgi@example.com');
  assert.equal(row.role, 'staff');
  assert.doesNotMatch(row.password_hash, new RegExp(made.password));
  assert.equal(await verifyPassword(made.password, row.password_hash), true);
});

test('two accounts get two different passwords', async () => {
  const { accounts } = await setup();
  const first = await accounts.create(valid);
  const second = await accounts.create({ ...valid, email: 'other@example.com', role: 'student' });
  assert.notEqual(first.password, second.password);
});

test('an email that is already taken is refused, whatever its case, and nothing is added', async () => {
  const { db, accounts } = await setup();
  await accounts.create(valid);
  await assert.rejects(accounts.create({ ...valid, email: 'GEORGI@example.com' }), { code: 'email_taken' });
  assert.equal(await countRows(db, 'users'), 1);
});

test('a bad email is refused: missing, not text, no @, too long, or with a NUL character', async () => {
  const { db, accounts } = await setup();
  for (const email of [undefined, 42, '', '   ', 'no-at-sign', `${'a'.repeat(250)}@x.bg`, 'a\u0000@x.bg']) {
    await assert.rejects(accounts.create({ ...valid, email }), { code: 'invalid_input' }, String(email));
  }
  assert.equal(await countRows(db, 'users'), 0);
});

test('a bad name is refused: missing, not text, blank, too long, or with a NUL character', async () => {
  const { db, accounts } = await setup();
  for (const name of [undefined, 7, '', '   ', 'a'.repeat(101), 'Ге\u0000орги']) {
    await assert.rejects(accounts.create({ ...valid, name }), { code: 'invalid_input' }, String(name));
  }
  assert.equal(await countRows(db, 'users'), 0);
});

test('a role that is neither student nor staff is refused', async () => {
  const { db, accounts } = await setup();
  for (const role of [undefined, '', 'admin', 'Staff']) {
    await assert.rejects(accounts.create({ ...valid, role }), { code: 'invalid_input' }, String(role));
  }
  assert.equal(await countRows(db, 'users'), 0);
});
