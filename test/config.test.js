// The environment is checked before the app starts: a wrong one is refused with every bad name, never a value.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const { loadConfig, ConfigError } = require('../src/config');

const database = { DATABASE_URL: 'postgres://u:p@h/d' };
const production = { NODE_ENV: 'production', ...database, PUBLIC_BASE_URL: 'https://lab.onrender.com' };
const refused = (env) => {
  try {
    loadConfig(env);
  } catch (error) {
    assert.ok(error instanceof ConfigError);
    return error;
  }
  return assert.fail('the environment should have been refused');
};

test('development with only the database set starts on port 3000, and says what is off', () => {
  const config = loadConfig(database);
  assert.equal(config.production, false);
  assert.equal(config.port, 3000);
  assert.equal(config.databaseUrl, database.DATABASE_URL);
  assert.equal(config.notes.length, 2);
  assert.match(config.notes.join('\n'), /Google sign-in is off/);
  assert.match(config.notes.join('\n'), /fallback rule/);
});

test('production with its required variables starts', () => {
  const config = loadConfig({ ...production, PORT: '10000' });
  assert.equal(config.production, true);
  assert.equal(config.port, 10000);
});

test('the database address is required in every mode, and it must be a PostgreSQL address', () => {
  assert.deepEqual(refused({}).problems, ['DATABASE_URL is required']);
  assert.doesNotThrow(() => loadConfig({ DATABASE_URL: 'postgresql://u:p@h/d?sslmode=require' }));
  for (const DATABASE_URL of ['data/lab-booking.db', 'mysql://u:p@h/d', 'sup3r-secret-value']) {
    const error = refused({ DATABASE_URL });
    assert.match(error.message, /DATABASE_URL must be a PostgreSQL address/);
    assert.ok(!error.message.includes(DATABASE_URL), 'the value is never repeated');
  }
});

test('production without the required variables is refused, naming all of them at once', () => {
  const error = refused({ NODE_ENV: 'production' });
  assert.deepEqual(error.problems, ['DATABASE_URL is required', 'PUBLIC_BASE_URL is required in production']);
  assert.match(error.message, /DATABASE_URL/);
  assert.match(error.message, /PUBLIC_BASE_URL/);
});

test('a blank value counts as not set, like an unfilled line of .env.example', () => {
  const error = refused({ ...production, DATABASE_URL: '   ', PUBLIC_BASE_URL: '' });
  assert.deepEqual(error.problems, ['DATABASE_URL is required', 'PUBLIC_BASE_URL is required in production']);
});

test('the mode must be development, production or test', () => {
  assert.equal(loadConfig({ ...database, NODE_ENV: 'test' }).production, false);
  assert.match(refused({ ...database, NODE_ENV: 'prod' }).message, /NODE_ENV must be one of/);
  assert.match(refused({ ...database, NODE_ENV: 'Production' }).message, /NODE_ENV/);
});

test('PORT is a whole number from 1 to 65535, and the message does not repeat the value', () => {
  assert.equal(loadConfig({ ...database, PORT: '8080' }).port, 8080);
  for (const PORT of ['abc', '0', '65536', '1.5', '-1', '80 80']) {
    const error = refused({ ...database, PORT });
    assert.match(error.message, /PORT must be a whole number/);
    assert.ok(!error.message.includes(PORT), PORT);
  }
});

test('PUBLIC_BASE_URL must be an http or https address', () => {
  assert.doesNotThrow(() => loadConfig({ ...database, PUBLIC_BASE_URL: 'http://localhost:3000' }));
  assert.doesNotThrow(() => loadConfig({ ...database, PUBLIC_BASE_URL: 'https://lab.onrender.com' }));
  for (const PUBLIC_BASE_URL of ['localhost:3000', 'ftp://lab.test', 'not an address', 'lab.onrender.com']) {
    assert.match(refused({ ...database, PUBLIC_BASE_URL }).message, /PUBLIC_BASE_URL must be an address/, PUBLIC_BASE_URL);
  }
});

test('Google sign-in is all or nothing: one half is refused, both together need PUBLIC_BASE_URL', () => {
  assert.match(refused({ ...database, GOOGLE_CLIENT_ID: 'id' }).message, /must be set together/);
  assert.match(refused({ ...database, GOOGLE_CLIENT_SECRET: 'secret' }).message, /must be set together/);
  assert.match(refused({ ...database, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' }).message, /needs PUBLIC_BASE_URL/);

  const config = loadConfig({ ...database, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', PUBLIC_BASE_URL: 'http://localhost:3000' });
  assert.doesNotMatch(config.notes.join('\n'), /Google sign-in is off/);
});

test('with a model key the model note is gone', () => {
  assert.doesNotMatch(loadConfig({ ...database, GEMINI_API_KEY: 'k' }).notes.join('\n'), /fallback rule/);
});

test('a refusal never contains a value, whatever is wrong', () => {
  const secrets = ['sup3r-secret-value', 'postgres://admin:hunter2@db.example/prod', 'AIza-not-a-real-key'];
  const error = refused({
    NODE_ENV: 'prod',
    PORT: 'sup3r-secret-value',
    DATABASE_URL: secrets[1],
    GOOGLE_CLIENT_SECRET: secrets[0],
    GEMINI_API_KEY: secrets[2],
  });
  for (const secret of secrets) assert.ok(!error.message.includes(secret), secret);
});

test('npm start with a database that cannot be reached: exit code 1, one sentence, no stack and no password', () => {
  const result = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', join(__dirname, '..', 'src', 'index.js')], {
    env: { PATH: process.env.PATH, DATABASE_URL: 'postgres://someone:hunter2@127.0.0.1:1/nothing' }, // port 1: nothing listens
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /the database cannot be reached/);
  assert.doesNotMatch(result.stderr, /at .*\.js:\d+/, 'a message, not a stack trace');
  assert.doesNotMatch(result.stderr + result.stdout, /hunter2/);
  assert.doesNotMatch(result.stdout, /listening/);
});

test('npm start refuses a production environment that is not set up: exit code 1, the names, and no server', () => {
  // A clean environment of its own, so no real DATABASE_URL of the machine can leak into the test.
  const result = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', join(__dirname, '..', 'src', 'index.js')], {
    env: { PATH: process.env.PATH, NODE_ENV: 'production' },
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /DATABASE_URL is required/);
  assert.match(result.stderr, /PUBLIC_BASE_URL is required in production/);
  assert.doesNotMatch(result.stderr, /at .*\.js:\d+/, 'a message, not a stack trace');
  assert.doesNotMatch(result.stdout, /listening/);
});
