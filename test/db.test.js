const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Pool } = require('pg');
const { openDatabase, migrate } = require('../src/data/db');
const { createData } = require('../src/data');
const { openTestDatabase, terminateConnection } = require('./helpers');

const tablesOf = async (db) =>
  (await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema()")).rows.map((r) => r.table_name);

test('opening a database applies the numbered migrations, once', async () => {
  const db = await openTestDatabase();
  const { rows } = await db.query('SELECT name FROM schema_migrations ORDER BY name');
  assert.deepEqual(rows.map((r) => r.name), ['001_init.sql', '002_bookings.sql', '003_identities.sql']);
  assert.deepEqual(await migrate(db), [], 'a second run applies nothing');
});

test('two instances that start at the same moment apply each migration exactly once', async () => {
  const db = await openTestDatabase({ migrated: false });
  const [first, second] = await Promise.all([migrate(db), migrate(db)]);
  assert.equal(first.length + second.length, 3, 'three migrations, shared between the two runs, never run twice');
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM schema_migrations')).rows[0].n, 3);
});

test('a migration that fails is rolled back completely and reported by name', async () => {
  const db = await openTestDatabase({ migrated: false });
  const dir = mkdtempSync(join(tmpdir(), 'migrations-'));
  try {
    writeFileSync(join(dir, '001_ok.sql'), 'CREATE TABLE a (id INTEGER);');
    writeFileSync(join(dir, '002_bad.sql'), 'CREATE TABLE b (id INTEGER); THIS IS NOT SQL;');
    writeFileSync(join(dir, 'notes.txt'), 'not a migration');
    await assert.rejects(migrate(db, dir), /migration 002_bad\.sql failed/);
    const tables = await tablesOf(db);
    assert.ok(tables.includes('a'), '001 stays applied');
    assert.ok(!tables.includes('b'), '002 left nothing behind');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a database that nothing answers on IPv6 or IPv4 still says why, though Node gives that error no message of its own', async (context) => {
  context.mock.method(Pool.prototype, 'query', async () => {
    throw new AggregateError([new Error('connect ECONNREFUSED ::1:5433'), new Error('connect ECONNREFUSED 127.0.0.1:5433')]);
  });
  await assert.rejects(openDatabase('postgres://someone:hunter2@localhost:5433/nothing'), (error) => {
    assert.match(error.message, /^the database cannot be reached: connect ECONNREFUSED ::1:5433; connect ECONNREFUSED 127\.0\.0\.1:5433$/);
    return true;
  });
});

test('a database that cannot be reached is one sentence that does not contain the password', async () => {
  // Port 1 has nothing listening: the connection is refused at once.
  await assert.rejects(openDatabase('postgres://someone:hunter2@127.0.0.1:1/nothing'), (error) => {
    assert.match(error.message, /the database cannot be reached/);
    assert.doesNotMatch(error.message, /hunter2/);
    return true;
  });
});

test('a connection that the server ends is logged and replaced: the next query works and nothing crashes', async (context) => {
  const db = await openTestDatabase();
  const logged = [];
  context.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));

  const client = await db.connect();
  const { rows } = await client.query('SELECT pg_backend_pid() AS pid');
  client.release(); // idle again, as when Neon pauses an unused database
  await terminateConnection(rows[0].pid);

  for (let waited = 0; logged.length === 0 && waited < 50; waited += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(logged.length, 1);
  assert.match(logged[0], /A database connection was lost/);
  assert.equal((await db.query('SELECT 1 AS ok')).rows[0].ok, 1, 'a new connection is made');
});

test('deleting a lab deletes its workstations; deleting a user ends their sessions', async () => {
  const db = await openTestDatabase();
  const data = createData(db);
  const lab = await data.labs.create('А');
  await data.labs.addWorkstation(lab, 'PC-01');
  const user = await data.users.create({ email: 'a@demo.test', name: 'А', passwordHash: 'x', role: 'student' });
  await data.sessions.create({ tokenHash: 'h', userId: user, expiresAt: 10 });

  await db.query('DELETE FROM labs WHERE id = $1', [lab]);
  await db.query('DELETE FROM users WHERE id = $1', [user]);
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM workstations')).rows[0].n, 0);
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM sessions')).rows[0].n, 0);
});

test('an email can be used once, and a role must be student or staff', async () => {
  const data = createData(await openTestDatabase());
  await data.users.create({ email: 'a@demo.test', name: 'А', passwordHash: 'x', role: 'student' });
  await assert.rejects(data.users.create({ email: 'a@demo.test', name: 'Б', passwordHash: 'x', role: 'student' }), /unique/);
  await assert.rejects(data.users.create({ email: 'b@demo.test', name: 'Б', passwordHash: 'x', role: 'admin' }), /check constraint/);
});

test('a session expiry in milliseconds fits the column, and a session is found only until it expires', async () => {
  const data = createData(await openTestDatabase());
  const user = await data.users.create({ email: 'a@demo.test', name: 'А', passwordHash: 'x', role: 'student' });
  const expiresAt = Date.UTC(2026, 11, 8);
  await data.sessions.create({ tokenHash: 'h', userId: user, expiresAt });
  assert.equal((await data.sessions.findActive('h', expiresAt - 1)).id, user);
  assert.equal(await data.sessions.findActive('h', expiresAt), undefined);
  assert.equal(await data.sessions.findActive('other', 0), undefined);
});
