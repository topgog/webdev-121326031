// Sign-in with Google, without Google: the client against a fake fetch, and the flow against a fake client.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { openDatabase } = require('../src/data/db');
const { createData } = require('../src/data');
const { createAuthService } = require('../src/services/auth');
const { createGoogleClient, createGoogleSignIn, clientFromEnv } = require('../src/services/google');
const { hashPassword } = require('../src/services/password');

const NOW = Date.UTC(2026, 11, 2, 12, 0, 0);
const claims = (overrides = {}) => ({
  iss: 'https://accounts.google.com',
  aud: 'client-1',
  exp: Math.floor(NOW / 1000) + 3600,
  sub: 'g-123',
  email: 'ana@demo.test',
  email_verified: true,
  ...overrides,
});
const idToken = (payload) => `header.${Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload)).toString('base64url')}.signature`;

// A fetch that answers once with the given status and body, and remembers what it was asked.
function fakeFetch(status, body) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  fn.calls = calls;
  return fn;
}
const makeClient = (fetchImpl, extra = {}) =>
  createGoogleClient({ clientId: 'client-1', clientSecret: 'shh-secret', redirectUri: 'https://app.test/api/auth/google/callback', fetchImpl, now: () => NOW, ...extra });

test('the authorization address asks for the code flow with state and a PKCE challenge, for the id and the email only, with no secret in it', () => {
  const url = new URL(makeClient(fakeFetch(200, {})).authorizationUrl({ state: 's-1', codeChallenge: 'c-1' }));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('client_id'), 'client-1');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://app.test/api/auth/google/callback');
  assert.equal(url.searchParams.get('scope'), 'openid email');
  assert.equal(url.searchParams.get('state'), 's-1');
  assert.equal(url.searchParams.get('code_challenge'), 'c-1');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.doesNotMatch(url.href, /shh-secret/);
});

test('exchanging the code sends it with the verifier and the secret to the token endpoint, and returns what Google vouches for', async () => {
  const fetchImpl = fakeFetch(200, { id_token: idToken(claims()) });
  const profile = await makeClient(fetchImpl).exchange({ code: 'the-code', codeVerifier: 'the-verifier' });
  assert.deepEqual(profile, { subject: 'g-123', email: 'ana@demo.test', emailVerified: true });
  const [{ url, init }] = fetchImpl.calls;
  assert.equal(url, 'https://oauth2.googleapis.com/token');
  assert.equal(init.method, 'POST');
  const sent = new URLSearchParams(init.body);
  assert.equal(sent.get('code'), 'the-code');
  assert.equal(sent.get('code_verifier'), 'the-verifier');
  assert.equal(sent.get('client_secret'), 'shh-secret');
  assert.equal(sent.get('grant_type'), 'authorization_code');
  assert.equal(sent.get('redirect_uri'), 'https://app.test/api/auth/google/callback');
});

test('email_verified counts only when it is true or the text "true"; the other issuer spelling is accepted', async () => {
  const verified = async (value, extra) => (await makeClient(fakeFetch(200, { id_token: idToken(claims({ email_verified: value, ...extra })) })).exchange({ code: 'c', codeVerifier: 'v' })).emailVerified;
  assert.equal(await verified(true), true);
  assert.equal(await verified('true'), true);
  assert.equal(await verified(false), false);
  assert.equal(await verified('false'), false);
  assert.equal(await verified(undefined), false);
  assert.equal(await verified(true, { iss: 'accounts.google.com' }), true);
});

test('an answer that is not a good id token is an error: refusal, no token, not three parts, not JSON, other issuer, other client, expired', async () => {
  const bad = [
    fakeFetch(400, { error: 'invalid_grant' }),
    fakeFetch(200, {}),
    fakeFetch(200, { id_token: 'only.two' }),
    fakeFetch(200, { id_token: 42 }),
    fakeFetch(200, { id_token: idToken('this is not json') }),
    fakeFetch(200, { id_token: idToken(claims({ iss: 'https://evil.test' })) }),
    fakeFetch(200, { id_token: idToken(claims({ aud: 'another-client' })) }),
    fakeFetch(200, { id_token: idToken(claims({ exp: Math.floor(NOW / 1000) - 1 })) }),
    fakeFetch(200, { id_token: idToken(claims({ exp: undefined })) }),
  ];
  for (const fetchImpl of bad) {
    await assert.rejects(makeClient(fetchImpl).exchange({ code: 'c', codeVerifier: 'v' }));
  }
});

test('a Google that does not answer is cut off at the timeout', async () => {
  const hanging = (url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  const keepAlive = setTimeout(() => {}, 2000); // AbortSignal.timeout does not hold the process open, and this fake has no socket
  try {
    await assert.rejects(makeClient(hanging, { timeoutMs: 20 }).exchange({ code: 'c', codeVerifier: 'v' }), (error) => error.name === 'TimeoutError');
  } finally {
    clearTimeout(keepAlive);
  }
});

test('the real client uses fetch when none is given', async (context) => {
  const original = globalThis.fetch;
  const fetchImpl = fakeFetch(200, { id_token: idToken(claims()) });
  globalThis.fetch = fetchImpl;
  context.after(() => {
    globalThis.fetch = original;
  });
  const client = createGoogleClient({ clientId: 'client-1', clientSecret: 's', redirectUri: 'https://app.test/cb', now: () => NOW });
  assert.equal((await client.exchange({ code: 'c', codeVerifier: 'v' })).subject, 'g-123');
  assert.equal(fetchImpl.calls.length, 1);
});

test('clientFromEnv gives no client unless the id, the secret and the public address are all set; the redirect address comes from the public one', () => {
  const full = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', PUBLIC_BASE_URL: 'https://app.test/' };
  assert.equal(clientFromEnv({}), null);
  for (const missing of Object.keys(full)) {
    const env = { ...full };
    delete env[missing];
    assert.equal(clientFromEnv(env), null, missing);
  }
  const url = new URL(clientFromEnv(full).authorizationUrl({ state: 's', codeChallenge: 'c' }));
  assert.equal(url.searchParams.get('redirect_uri'), 'https://app.test/api/auth/google/callback');
  assert.equal(url.searchParams.get('client_id'), 'id');
});

// ---- the flow: a fake client, the real auth service on an in-memory database ----

async function setup({ profile = { subject: 'g-123', email: 'ana@demo.test', emailVerified: true }, configured = true } = {}) {
  const db = openDatabase(':memory:');
  const data = createData(db);
  const auth = createAuthService({ users: data.users, sessions: data.sessions, identities: data.identities, now: () => NOW });
  data.users.create({ email: 'ana@demo.test', name: 'Ана', passwordHash: await hashPassword('correct horse'), role: 'student' });
  const asked = [];
  const client = {
    authorizationUrl: ({ state, codeChallenge }) => `https://accounts.example.test/auth?state=${state}&challenge=${codeChallenge}`,
    exchange: async (request) => {
      asked.push(request);
      if (profile instanceof Error) throw profile;
      return profile;
    },
  };
  return { db, asked, flow: createGoogleSignIn({ client: configured ? client : null, auth }) };
}
const rejects = (promise, code) => assert.rejects(promise, (error) => error.code === code, code);

test('beginning a sign-in gives a fresh state and PKCE verifier each time, and the challenge is the SHA-256 of the verifier', async () => {
  const { flow } = await setup();
  const first = flow.begin();
  const second = flow.begin();
  const [state, verifier] = first.saved.split('.');
  const url = new URL(first.url);
  assert.equal(url.searchParams.get('state'), state);
  assert.equal(url.searchParams.get('challenge'), crypto.createHash('sha256').update(verifier).digest('base64url'));
  assert.doesNotMatch(first.url, new RegExp(verifier), 'the verifier never leaves the server and the cookie');
  assert.ok(state.length >= 40 && verifier.length >= 40);
  assert.notEqual(first.saved, second.saved);
});

test('without a client the sign-in is not configured, at both steps', async () => {
  const { flow } = await setup({ configured: false });
  assert.throws(() => flow.begin(), (error) => error.code === 'oauth_not_configured');
  await rejects(flow.complete({ query: { state: 'a', code: 'b' }, saved: 'a.b' }), 'oauth_not_configured');
});

test('AC-8 coming back with the state this browser started with and a code gives a session for the linked account', async () => {
  const { flow, asked, db } = await setup();
  const { saved } = flow.begin();
  const [state, verifier] = saved.split('.');
  const session = await flow.complete({ query: { state, code: 'the-code' }, saved });
  assert.equal(session.user.email, 'ana@demo.test');
  assert.deepEqual(asked, [{ code: 'the-code', codeVerifier: verifier }]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
});

test('a state that is missing, different, or not text, or no saved state at all, is refused before Google is asked', async () => {
  const { flow, asked } = await setup();
  const { saved } = flow.begin();
  const [state] = saved.split('.');
  const cases = [
    [{ code: 'c' }, saved],
    [{ state: 'another-state', code: 'c' }, saved],
    [{ state: [state, state], code: 'c' }, saved],
    [{ state: state.slice(0, -1), code: 'c' }, saved],
    [{ state, code: 'c' }, undefined],
    [{ state, code: 'c' }, 7],
    [{ state, code: 'c' }, state],
    [{ state, code: 'c' }, `${state}.`],
    [{ state, code: 'c' }, `.${saved.split('.')[1]}`],
    [undefined, saved],
  ];
  for (const [query, cookie] of cases) {
    await rejects(flow.complete({ query, saved: cookie }), 'oauth_state');
  }
  assert.equal(asked.length, 0);
});

test('a refusal on the Google page is oauth_denied, and a missing or odd code is oauth_failed; Google is not asked', async () => {
  const { flow, asked } = await setup();
  const { saved } = flow.begin();
  const [state] = saved.split('.');
  await rejects(flow.complete({ query: { state, error: 'access_denied' }, saved }), 'oauth_denied');
  for (const code of [undefined, '', ['a', 'b'], 5]) {
    await rejects(flow.complete({ query: { state, code }, saved }), 'oauth_failed');
  }
  assert.equal(asked.length, 0);
});

test('a Google that fails is oauth_failed, and what is logged holds neither the code nor the secret', async (context) => {
  const { flow } = await setup({ profile: new Error('Google answered 400') });
  const logged = [];
  context.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
  const { saved } = flow.begin();
  const [state] = saved.split('.');
  await rejects(flow.complete({ query: { state, code: 'secret-code-123' }, saved }), 'oauth_failed');
  assert.equal(logged.length, 1);
  assert.match(logged[0], /Google answered 400/);
  assert.doesNotMatch(logged[0], /secret-code-123/);
});

test('AC-8 what Google vouches for is judged by the account rules: an unverified email and an unknown email are refused', async () => {
  for (const [profile, code] of [
    [{ subject: 'g-1', email: 'ana@demo.test', emailVerified: false }, 'email_not_verified'],
    [{ subject: 'g-1', email: 'nobody@demo.test', emailVerified: true }, 'no_account'],
  ]) {
    const { flow, db } = await setup({ profile });
    const { saved } = flow.begin();
    await rejects(flow.complete({ query: { state: saved.split('.')[0], code: 'c' }, saved }), code);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM identities').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  }
});
