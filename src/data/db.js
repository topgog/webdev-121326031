// Opens the Postgres connection pool and applies the numbered files in migrations/.
// The only code outside this folder that may know SQL exists is the migration files.
const { Pool } = require('pg');
const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { describeError } = require('../reason');

const MIGRATIONS_DIR = join(__dirname, '..', '..', 'migrations');
// Any fixed number will do. Two instances that start together take turns on it, so a migration never runs twice.
const MIGRATION_LOCK = 482001;

// The database cannot be used at start-up. The message is one sentence for the person who runs the app: no stack, no address.
class DatabaseError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DatabaseError';
  }
}

// Runs one callback inside a transaction on one connection: COMMIT when it returns, ROLLBACK when it throws.
// A connection that failed is thrown away instead of going back to the pool.
async function inTransaction(pool, work) {
  const client = await pool.connect();
  let failure;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    failure = error;
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release(failure);
  }
}

// Runs every migration that has not run yet, each in its own transaction.
// Returns the names it applied.
async function migrate(pool, dir = MIGRATIONS_DIR) {
  const files = readdirSync(dir)
    .filter((file) => /^\d+_.+\.sql$/.test(file))
    .sort();
  const applied = [];

  for (const file of files) {
    try {
      await inTransaction(pool, async (client) => {
        await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
        await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
          name       TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
        const done = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [file]);
        if (done.rowCount > 0) return;
        await client.query(readFileSync(join(dir, file), 'utf8'));
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        applied.push(file);
      });
    } catch (error) {
      throw new DatabaseError(`migration ${file} failed: ${error.message}`);
    }
  }
  return applied;
}

// connectionString is DATABASE_URL. schema is for tests: every connection then works inside that schema only.
// A connection the server drops (Neon pauses an idle database) is logged and replaced, never a crash.
async function openDatabase(connectionString, { schema, max = 10 } = {}) {
  const pool = new Pool({
    connectionString,
    max,
    connectionTimeoutMillis: 10_000, // a database that is waking up may need a few seconds
    idleTimeoutMillis: 30_000, // shorter than the time after which Neon pauses an idle database
    query_timeout: 15_000,
    ...(schema ? { options: `-c search_path=${schema}` } : {}),
  });
  pool.on('error', (error) => console.error(`A database connection was lost: ${describeError(error)}`));
  try {
    await pool.query('SELECT 1');
  } catch (error) {
    await pool.end().catch(() => {});
    throw new DatabaseError(`the database cannot be reached: ${describeError(error)}`);
  }
  try {
    await migrate(pool);
  } catch (error) {
    await pool.end().catch(() => {});
    throw error;
  }
  return pool;
}

module.exports = { openDatabase, migrate, inTransaction, DatabaseError };
