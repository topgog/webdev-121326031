// Sign-in with Google through the real routes, with a fake Google. The rows of users and identities are what is checked.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, addUser, countRows } = require('./helpers');

// A Google that answers with whatever profile the test sets. It records what it was asked.
const google = {
  profile: { subject: 'g-123', email: 'ana@demo.test', emailVerified: true },
  failure: null,
  asked: [],
  authorizationUrl: ({ state, codeChallenge }) => `https://accounts.example.test/auth?state=${state}&code_challenge=${codeChallenge}`,
  exchange: async (request) => {
    google.asked.push(request);
    if (google.failure) throw google.failure;
    return google.profile;
  },
};

let t;
before(async () => {
  t = await startApp({ googleClient: google });
  await addUser(t.data, { email: 'ana@demo.test', password: 'ana-password', name: 'Ана' });
});
after(() => t.close());
beforeEach(async () => {
  google.profile = { subject: 'g-123', email: 'ana@demo.test', emailVerified: true };
  google.failure = null;
  google.asked = [];
  await t.db.query('DELETE FROM identities');
  await t.db.query('DELETE FROM sessions');
});

const rows = (table) => countRows(t.db, table);
const manual = { redirect: 'manual' };

// Step 1 as a browser does it: follow nothing, keep the cookie and read the state out of the address.
async function begin(base = t.base) {
  const response = await fetch(`${base}/api/auth/google`, manual);
  const location = response.headers.get('location');
  const cookie = (response.headers.getSetCookie().find((c) => c.startsWith('google_oauth=')) ?? '').split(';')[0];
  return { response, location, cookie, state: location.startsWith('https://') ? new URL(location).searchParams.get('state') : null };
}
const callback = (query, cookie) => fetch(`${t.base}/api/auth/google/callback?${new URLSearchParams(query)}`, { ...manual, headers: cookie ? { Cookie: cookie } : {} });
const sessionCookie = (response) => (response.headers.getSetCookie().find((c) => c.startsWith('sid=')) ?? '').split(';')[0];

test('starting a sign-in redirects to Google with a state and a challenge, and keeps the state in a cookie that JavaScript cannot read', async () => {
  const { response, location, cookie, state } = await begin();
  assert.equal(response.status, 302);
  assert.match(location, /^https:\/\/accounts\.example\.test\/auth\?/);
  assert.ok(state && state.length >= 40);
  assert.match(new URL(location).searchParams.get('code_challenge'), /^[\w-]{43}$/);
  assert.ok(cookie.startsWith(`google_oauth=${state}.`));
  const full = response.headers.getSetCookie().find((c) => c.startsWith('google_oauth='));
  assert.match(full, /HttpOnly/i);
  assert.match(full, /SameSite=Lax/i);
  assert.match(full, /Path=\/api\/auth\/google/);
  assert.match(full, /Max-Age=600/);
  assert.doesNotMatch(full, /Secure/i, 'not in development');
});

test('in production the cookie of a started sign-in is Secure', async () => {
  const prod = await startApp({ production: true, googleClient: google });
  try {
    const response = await fetch(`${prod.base}/api/auth/google`, manual);
    assert.match(response.headers.getSetCookie().find((c) => c.startsWith('google_oauth=')), /Secure/);
  } finally {
    await prod.close();
  }
});

test('AC-8 a user who registered with a password signs in with Google with the same verified email: the same account, one row in users', async () => {
  const { state, cookie } = await begin();
  const response = await callback({ code: 'the-code', state }, cookie);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/labs');
  const sid = sessionCookie(response);
  assert.ok(sid.length > 10);
  assert.match(response.headers.getSetCookie().find((c) => c.startsWith('sid=')), /HttpOnly/i);

  const me = await (await fetch(`${t.base}/api/auth/me`, { headers: { Cookie: sid } })).json();
  assert.equal(me.user.email, 'ana@demo.test');
  assert.equal(await rows('users'), 1);
  assert.equal(await rows('identities'), 1);
  assert.equal(google.asked.length, 1);
  assert.equal(google.asked[0].code, 'the-code');

  const forgotten = response.headers.getSetCookie().find((c) => c.startsWith('google_oauth='));
  assert.match(forgotten, /Expires=Thu, 01 Jan 1970/, 'the browser is told to forget the state');
});

test('AC-8 the same Google account signs in again as the same user, and the password still works', async () => {
  for (let i = 0; i < 2; i += 1) {
    const { state, cookie } = await begin();
    assert.equal((await callback({ code: 'c', state }, cookie)).headers.get('location'), '/labs');
  }
  assert.equal(await rows('identities'), 1);
  const login = await fetch(`${t.base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'ana@demo.test', password: 'ana-password' }),
  });
  assert.equal(login.status, 200);
});

test('a callback with no cookie, or a wrong state, goes back to /login with oauth_state, and Google is not asked', async () => {
  const { state, cookie } = await begin();
  for (const [query, saved] of [
    [{ code: 'c', state }, undefined],
    [{ code: 'c', state: 'not-the-state' }, cookie],
    [{ code: 'c' }, cookie],
  ]) {
    const response = await callback(query, saved);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/login?google=oauth_state');
    assert.equal(sessionCookie(response), '');
  }
  assert.equal(google.asked.length, 0);
  assert.equal(await rows('sessions'), 0);
});

test('every refusal goes back to /login with the code of the rule, no session and no new row', async () => {
  const cases = [
    ['oauth_denied', () => {}, { error: 'access_denied' }],
    ['email_not_verified', () => (google.profile = { subject: 'g-1', email: 'ana@demo.test', emailVerified: false }), {}],
    ['no_account', () => (google.profile = { subject: 'g-1', email: 'nobody@demo.test', emailVerified: true }), {}],
    ['oauth_failed', () => (google.failure = new Error('Google answered 500')), {}],
  ];
  for (const [code, arrange, extra] of cases) {
    arrange();
    const { state, cookie } = await begin();
    const response = await callback({ code: 'c', state, ...extra }, cookie);
    assert.equal(response.headers.get('location'), `/login?google=${code}`, code);
    assert.equal(sessionCookie(response), '', code);
    google.failure = null;
  }
  assert.equal(await rows('users'), 1);
  assert.equal(await rows('identities'), 0);
  assert.equal(await rows('sessions'), 0);
});

test('a second Google account for a user who has one is refused with already_linked', async () => {
  let flow = await begin();
  await callback({ code: 'c', state: flow.state }, flow.cookie);
  google.profile = { subject: 'g-another', email: 'ana@demo.test', emailVerified: true };
  flow = await begin();
  const response = await callback({ code: 'c', state: flow.state }, flow.cookie);
  assert.equal(response.headers.get('location'), '/login?google=already_linked');
  assert.equal(await rows('identities'), 1);
});

test('when Google sign-in is not set up, starting it goes back to /login with oauth_not_configured', async () => {
  const bare = await startApp({ googleClient: null });
  try {
    const response = await fetch(`${bare.base}/api/auth/google`, manual);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/login?google=oauth_not_configured');
    assert.equal(response.headers.getSetCookie().length, 0);
  } finally {
    await bare.close();
  }
});

test('a failure that is not one of our rules is a 500 with a sentence, not a redirect', async (context) => {
  context.mock.method(console, 'error', () => {});
  const broken = await startApp({
    googleClient: {
      authorizationUrl: () => {
        throw new Error('boom');
      },
    },
  });
  try {
    const response = await fetch(`${broken.base}/api/auth/google`, manual);
    assert.equal(response.status, 500);
    assert.equal((await response.json()).error.code, 'internal');
  } finally {
    await broken.close();
  }
});
