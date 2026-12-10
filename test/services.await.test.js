// A service that does not wait for a write answers "done" while the write is still on its way, and loses the error if it fails.
// These tests give the services a data layer whose writes are slow, and check that each answer comes after its write.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAuthService } = require('../src/services/auth');
const { createBookingsService } = require('../src/services/bookings');
const { hashPassword } = require('../src/services/password');

// The write under test is much slower than what comes after it, so a service that does not wait for it
// answers while it is still running, and the check below sees the list without it.
const slow = (done, ms = 30) => async () => {
  await new Promise((resolve) => setTimeout(resolve, ms));
  done();
};

const ana = { id: 1, email: 'ana@demo.test', name: 'Ана', role: 'student' };

function authWithSlowWrites(finished) {
  const users = { findByEmail: async () => ({ ...ana, password_hash: hashPasswordSync }) };
  const sessions = {
    removeExpired: slow(() => finished.push('removeExpired'), 200),
    create: slow(() => finished.push('create')),
    remove: slow(() => finished.push('remove')),
    findActive: async () => undefined,
  };
  const identities = {
    findUser: async () => undefined,
    subjectOf: async () => undefined,
    link: slow(() => finished.push('link'), 400),
  };
  return createAuthService({ users, sessions, identities, now: () => 1_000 });
}

let hashPasswordSync;
test('login answers only after the old sessions are cleared and the new one is stored', async () => {
  hashPasswordSync = await hashPassword('correct horse');
  const finished = [];
  await authWithSlowWrites(finished).login('ana@demo.test', 'correct horse');
  assert.deepEqual(finished, ['removeExpired', 'create']);
});

test('signing in with a provider answers only after the link and the session are stored', async () => {
  const finished = [];
  await authWithSlowWrites(finished).signInWithProvider('google', { subject: 'g-1', email: 'ana@demo.test', emailVerified: true });
  assert.deepEqual(finished, ['link', 'removeExpired', 'create']);
});

test('logout answers only after the session is removed', async () => {
  const finished = [];
  await authWithSlowWrites(finished).logout('a-token');
  assert.deepEqual(finished, ['remove']);
});

test('cancelling answers only after the booking is removed', async () => {
  const finished = [];
  const service = createBookingsService({
    bookings: { findById: async () => ({ id: 5, user_id: ana.id }), remove: slow(() => finished.push('remove')) },
    workstations: {},
    now: () => Date.UTC(2026, 11, 1, 12, 0, 0),
  });
  await service.cancel(ana, 5);
  assert.deepEqual(finished, ['remove']);
});
