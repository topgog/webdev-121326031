// The rules of src/services/auth.js, with the real data layer on a PostgreSQL database of its own and a fake clock.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openTestDatabase, countRows } = require('./helpers');
const { createData } = require('../src/data');
const { createAuthService, SESSION_MS } = require('../src/services/auth');
const { hashPassword } = require('../src/services/password');

let db;
let data;
let clock;
let auth;

beforeEach(async () => {
  db = await openTestDatabase();
  data = createData(db);
  clock = { time: 1_000_000 };
  auth = createAuthService({ users: data.users, sessions: data.sessions, identities: data.identities, now: () => clock.time });
  await data.users.create({ email: 'ana@demo.test', name: 'Ана', passwordHash: await hashPassword('correct horse'), role: 'student' });
});

const rejects = (promise, code) => assert.rejects(promise, (error) => error.code === code);

test('login with the right password returns a token and the user, without the hash', async () => {
  const session = await auth.login('ana@demo.test', 'correct horse');
  assert.equal(session.user.name, 'Ана');
  assert.equal(session.user.role, 'student');
  assert.equal('password_hash' in session.user, false);
  assert.equal(session.expiresAt, clock.time + SESSION_MS);
  assert.ok(session.token.length >= 40);
});

test('login ignores capital letters and spaces around the email', async () => {
  const session = await auth.login('  Ana@Demo.TEST ', 'correct horse');
  assert.equal(session.user.email, 'ana@demo.test');
});

test('login rejects an email that is missing, not text or too long, as invalid input', async () => {
  await rejects(auth.login(undefined, 'correct horse'), 'invalid_input');
  await rejects(auth.login('', 'correct horse'), 'invalid_input');
  await rejects(auth.login('no-at-sign', 'correct horse'), 'invalid_input');
  await rejects(auth.login(`${'a'.repeat(250)}@demo.test`, 'correct horse'), 'invalid_input');
});

test('login rejects a password that is missing, not text or absurdly long, as invalid input', async () => {
  await rejects(auth.login('ana@demo.test', undefined), 'invalid_input');
  await rejects(auth.login('ana@demo.test', ''), 'invalid_input');
  await rejects(auth.login('ana@demo.test', 'x'.repeat(201)), 'invalid_input');
});

test('login rejects a wrong password and an unknown email with the same code', async () => {
  await rejects(auth.login('ana@demo.test', 'wrong'), 'invalid_credentials');
  await rejects(auth.login('nobody@demo.test', 'correct horse'), 'invalid_credentials');
});

test('the token opens a session for its owner, and a made-up token opens nothing', async () => {
  const { token } = await auth.login('ana@demo.test', 'correct horse');
  assert.equal((await auth.authenticate(token)).email, 'ana@demo.test');
  assert.equal(await auth.authenticate('made-up'), null);
  assert.equal(await auth.authenticate(undefined), null);
});

test('only the hash of the token is stored, never the token itself', async () => {
  const { token } = await auth.login('ana@demo.test', 'correct horse');
  const { rows } = await db.query('SELECT token_hash FROM sessions');
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].token_hash, token);
  assert.match(rows[0].token_hash, /^[0-9a-f]{64}$/);
});

test('a session stops working when it expires', async () => {
  const { token } = await auth.login('ana@demo.test', 'correct horse');
  clock.time += SESSION_MS - 1;
  assert.ok(await auth.authenticate(token));
  clock.time += 1;
  assert.equal(await auth.authenticate(token), null);
});

test('an expired session is cleaned up on the next sign-in', async () => {
  await auth.login('ana@demo.test', 'correct horse');
  clock.time += SESSION_MS + 1;
  assert.equal(await countRows(db, 'sessions'), 1);
  await auth.login('ana@demo.test', 'correct horse');
  assert.equal(await countRows(db, 'sessions'), 1, 'the old row is gone, only the new one remains');
});

test('logout ends the session, and logging out with no token is harmless', async () => {
  const { token } = await auth.login('ana@demo.test', 'correct horse');
  await auth.logout(token);
  assert.equal(await auth.authenticate(token), null);
  await auth.logout(undefined);
});

test('currentUser gives the user back, and refuses nobody', async () => {
  const { user } = await auth.login('ana@demo.test', 'correct horse');
  assert.equal(auth.currentUser(user), user);
  assert.throws(() => auth.currentUser(null), (error) => error.code === 'unauthenticated');
});

// Slice 6: sign-in through Google (AC-8). The profile is what Google vouched for; the rules are the service's.
const profile = (overrides = {}) => ({ subject: 'g-123', email: 'ana@demo.test', emailVerified: true, ...overrides });
const rowCount = (table) => countRows(db, table);
const addBoris = async () =>
  data.users.create({ email: 'boris@demo.test', name: 'Борис', passwordHash: await hashPassword('boris password'), role: 'student' });

test('AC-8 a user who registered with a password and signs in with Google with the same verified email gets the same account, and no second row', async () => {
  const registered = await auth.login('ana@demo.test', 'correct horse');
  const session = await auth.signInWithProvider('google', profile({ email: '  Ana@Demo.TEST ' }));
  assert.equal(session.user.id, registered.user.id);
  assert.equal(session.user.email, 'ana@demo.test');
  assert.equal(await rowCount('users'), 1);
  assert.equal(await rowCount('identities'), 1);
  assert.deepEqual(await auth.authenticate(session.token), session.user, 'the session works like one from a password');
  assert.equal((await auth.login('ana@demo.test', 'correct horse')).user.id, registered.user.id, 'the password still works');
});

test('AC-8 the next Google sign-in goes by the provider id: the same user, even if the email on the Google side is another one, and no new link', async () => {
  const first = await auth.signInWithProvider('google', profile());
  const again = await auth.signInWithProvider('google', profile({ email: 'somebody.else@gmail.test', emailVerified: false }));
  assert.equal(again.user.id, first.user.id);
  assert.equal(await rowCount('identities'), 1);
  assert.equal(await rowCount('users'), 1);
});

test('AC-8 an email that Google has not verified is refused: no link, no session, no new user', async () => {
  for (const emailVerified of [false, undefined, null, 'true', 1]) {
    await rejects(auth.signInWithProvider('google', profile({ emailVerified })), 'email_not_verified');
  }
  assert.equal(await rowCount('identities'), 0);
  assert.equal(await rowCount('sessions'), 0);
  assert.equal(await rowCount('users'), 1);
});

test('AC-8 a verified email that has no account here is refused, and no account is created', async () => {
  for (const email of ['nobody@demo.test', '', '   ', undefined, 7]) {
    await assert.rejects(auth.signInWithProvider('google', profile({ email })), (error) => error.code === 'no_account', String(email));
  }
  assert.equal(await rowCount('users'), 1);
  assert.equal(await rowCount('identities'), 0);
});

test('AC-8 a user who already has one Google account linked is not linked to a second one', async () => {
  await auth.signInWithProvider('google', profile({ subject: 'g-first' }));
  await rejects(auth.signInWithProvider('google', profile({ subject: 'g-second' })), 'already_linked');
  assert.equal(await rowCount('identities'), 1);
  assert.equal((await auth.signInWithProvider('google', profile({ subject: 'g-first' }))).user.email, 'ana@demo.test');
});

test('AC-8 a Google account signs in as the user it is linked to, never as another one with a matching email', async () => {
  await addBoris();
  const ana = await auth.signInWithProvider('google', profile({ subject: 'g-ana' }));
  const boris = await auth.signInWithProvider('google', profile({ subject: 'g-boris', email: 'boris@demo.test' }));
  assert.notEqual(ana.user.id, boris.user.id);
  assert.equal((await auth.signInWithProvider('google', profile({ subject: 'g-ana', email: 'boris@demo.test' }))).user.id, ana.user.id);
  assert.equal(await rowCount('identities'), 2);
});

test('a profile without a provider id is a failed sign-in, whatever else it says', async () => {
  for (const bad of [undefined, null, {}, profile({ subject: '' }), profile({ subject: 42 }), profile({ subject: undefined }), profile({ subject: 'g\u0000' })]) {
    await rejects(auth.signInWithProvider('google', bad), 'oauth_failed');
  }
  assert.equal(await rowCount('identities'), 0);
});

test('a text the database cannot store (a NUL character) is refused as invalid input, not as a server error', async () => {
  await rejects(auth.login('ana\u0000@demo.test', 'correct horse'), 'invalid_input');
});

test('AC-8 a verified Google email with a NUL character finds no account, and does not reach the database', async () => {
  await rejects(auth.signInWithProvider('google', profile({ email: 'ana\u0000@demo.test' })), 'no_account');
});
