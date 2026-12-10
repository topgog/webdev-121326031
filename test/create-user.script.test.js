const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { openTestDatabase } = require('./helpers');
const { createData } = require('../src/data');
const { verifyPassword } = require('../src/services/password');

const run = promisify(execFile);
const URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres';

// Runs scripts/create-user.js as a person would, against the schema of this test's database.
async function createUser(db, args, env = {}) {
  const schema = { DATABASE_URL: URL, PGOPTIONS: db.options.options };
  try {
    const out = await run(process.execPath, ['scripts/create-user.js', ...args], { env: { ...process.env, ...schema, ...env }, timeout: 20000 });
    return { code: 0, ...out };
  } catch (error) {
    return { code: error.code, stdout: error.stdout, stderr: error.stderr };
  }
}

test('create-user makes the account, prints the password once, and the stored hash matches it', async () => {
  const db = await openTestDatabase();
  const result = await createUser(db, ['Me@Example.com', 'Георги', 'staff']);
  assert.equal(result.code, 0, result.stderr);
  const [, line] = result.stdout.trim().split('\n');
  const [role, email, password] = line.trim().split(/\s+/);
  assert.deepEqual([role, email], ['staff', 'me@example.com']);
  const row = await createData(db).users.findByEmail('me@example.com');
  assert.equal(await verifyPassword(password, row.password_hash), true);
  assert.equal(result.stderr.includes(URL), false);
});

test('create-user without all three arguments prints how to use it and makes nothing', async () => {
  const db = await openTestDatabase();
  const result = await createUser(db, ['me@example.com', 'Георги']);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /Usage: node scripts\/create-user\.js/);
  assert.equal(await createData(db).users.count(), 0);
});

test('create-user answers a refused account with one sentence, not a stack', async () => {
  const db = await openTestDatabase();
  await createUser(db, ['me@example.com', 'Георги', 'staff']);
  const again = await createUser(db, ['me@example.com', 'Георги', 'student']);
  assert.equal(again.code, 1);
  assert.match(again.stderr, /Вече има акаунт с този имейл\./);
  assert.doesNotMatch(again.stderr, /\n\s+at /);
});

test('create-user without DATABASE_URL, or with a database that is not there, says so in one sentence', async () => {
  const db = await openTestDatabase();
  const none = await createUser(db, ['me@example.com', 'Георги', 'staff'], { DATABASE_URL: '' });
  assert.equal(none.code, 1);
  assert.match(none.stderr, /DATABASE_URL is required/);

  const gone = await createUser(db, ['me@example.com', 'Георги', 'staff'], { DATABASE_URL: 'postgres://postgres:postgres@127.0.0.1:1/none' });
  assert.equal(gone.code, 1);
  assert.match(gone.stderr, /the database cannot be reached/);
  assert.doesNotMatch(gone.stderr, /\n\s+at /);
});
