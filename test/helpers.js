// Shared by the tests: a real app on a random port, and a PostgreSQL database of its own for every test.
// "Of its own" is a schema: a fresh, empty set of tables inside the throwaway server that TEST_DATABASE_URL names,
// dropped again when the test ends. The server is the local one (in CI, a service container), never Neon.
const { after, afterEach, beforeEach } = require('node:test');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { openDatabase } = require('../src/data/db');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/services/password');

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres';

// The databases opened and not dropped yet. One opened inside a test (or its beforeEach) goes when that test ends;
// one opened in a before() hook, as a whole file of API tests shares, goes when the file ends.
const opened = [];
let inTest = false;
let admin;
const adminPool = () => {
  admin ||= new Pool({ connectionString: TEST_DATABASE_URL, max: 2 });
  return admin;
};

// A new database with every migration applied, empty. Dropped automatically after the test.
// With { migrated: false } the tables are not made: for the tests of the migrations themselves.
async function openTestDatabase({ migrated = true } = {}) {
  if (/neon\.tech/i.test(TEST_DATABASE_URL)) {
    throw new Error('TEST_DATABASE_URL points at Neon. The tests create and drop schemas: use a throwaway local PostgreSQL.');
  }
  const schema = `t_${crypto.randomBytes(6).toString('hex')}`;
  await adminPool().query(`CREATE SCHEMA ${schema}`);
  const db = migrated
    ? await openDatabase(TEST_DATABASE_URL, { schema })
    : new Pool({ connectionString: TEST_DATABASE_URL, options: `-c search_path=${schema}` });
  opened.push({ schema, db, perTest: inTest });
  return db;
}

// Ends one connection from outside, the way a database that restarts or pauses does.
const terminateConnection = (pid) => adminPool().query('SELECT pg_terminate_backend($1)', [pid]);

async function dropOpened(wanted) {
  for (const entry of opened.filter(wanted)) {
    opened.splice(opened.indexOf(entry), 1);
    await entry.db.end().catch(() => {}); // a test may have closed it already
    await adminPool().query(`DROP SCHEMA IF EXISTS ${entry.schema} CASCADE`);
  }
}

beforeEach(() => {
  inTest = true;
});
afterEach(async () => {
  inTest = false;
  await dropOpened((entry) => entry.perTest);
});
after(async () => {
  await dropOpened(() => true);
  if (admin) await admin.end();
});

async function startApp({ production = false, suggestClient = null, googleClient = null } = {}) {
  const db = await openTestDatabase();
  const clock = { time: Date.UTC(2026, 10, 19, 12, 0, 0) };
  const built = createApp({ db, now: () => clock.time, production, suggestClient, googleClient });
  const server = await new Promise((resolve) => {
    const s = built.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return {
    ...built,
    db,
    clock,
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

async function addUser(data, { email, password, name = 'Тест Потребител', role = 'student' }) {
  return data.users.create({ email, name, passwordHash: await hashPassword(password), role });
}

// Signs in through the real endpoint and returns the Cookie header for later requests.
async function signIn(base, email, password) {
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (response.status !== 200) throw new Error(`sign-in failed with ${response.status}`);
  return response.headers.get('set-cookie').split(';')[0];
}

const countRows = async (db, table) => (await db.query(`SELECT COUNT(*)::int AS n FROM ${table}`)).rows[0].n;

module.exports = { startApp, addUser, signIn, openTestDatabase, countRows, terminateConnection };
