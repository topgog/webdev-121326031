// What a visitor sees when something goes wrong: a sentence in JSON with the right status, and never a stack trace,
// a file path, or a piece of what they sent. 404, 400, 413 and 500, and the one case Express must finish itself.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { errorHandler } = require('../src/routes/errors');
const { startApp, addUser, signIn } = require('./helpers');

let t;
let cookie;
before(async () => {
  t = await startApp();
  await addUser(t.data, { email: 'ana@demo.test', password: 'ana-password', name: 'Ана' });
  cookie = await signIn(t.base, 'ana@demo.test', 'ana-password');
});
after(() => t.close());

const LEAKS = /\bat\s.+\.js|node_modules|\/home\/|\/workspaces\/|\bstack\b|\bError:|SyntaxError|pg-pool|express/;
const send = (path, { method = 'GET', body, headers = {} } = {}) =>
  fetch(`${t.base}${path}`, { method, body, headers: { 'Content-Type': 'application/json', ...headers } });

// The shape every error has, and nothing that gives the program away.
async function assertCleanError(response, status, code) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type'), /application\/json/);
  const text = await response.text();
  const { error } = JSON.parse(text);
  assert.equal(error.code, code);
  assert.ok(typeof error.message === 'string' && error.message.length > 0);
  assert.deepEqual(Object.keys(JSON.parse(text)), ['error']);
  assert.doesNotMatch(text, LEAKS);
  return error;
}

test('404: a path that does not exist is a sentence, for any method', async () => {
  for (const method of ['GET', 'POST', 'DELETE']) {
    await assertCleanError(await send('/api/nothing-here', { method }), 404, 'not_found');
  }
  await assertCleanError(await send('/nothing-here', { headers: { Cookie: cookie } }), 404, 'not_found');
});

test('400: an id in the path with a broken percent sign is refused as a bad request, not as a crash', async () => {
  await assertCleanError(await send('/api/bookings/%E0%A4%A', { method: 'DELETE' }), 400, 'bad_request');
});

test('400: a body that is not valid JSON is a sentence that does not repeat the body', async () => {
  const secret = 'my-password-is-hunter2';
  const error = await assertCleanError(
    await send('/api/auth/login', { method: 'POST', body: `{"email": "a@b.test", "password": "${secret}` }),
    400,
    'bad_request',
  );
  assert.doesNotMatch(error.message, /hunter2/);
});

test('413: a body over the limit is refused with its own sentence', async () => {
  const response = await send('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'a@b.test', password: 'x'.repeat(20_000) }) });
  await assertCleanError(response, 413, 'too_large');
});

test('500: an unexpected failure is a generic sentence, and the real error goes only to the log', async (context) => {
  const logged = [];
  context.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
  context.mock.method(t.data.labs, 'listWithWorkstationCount', async () => {
    throw new Error('relation "labs" does not exist at /home/app/src/data/labs.js:14');
  });
  const error = await assertCleanError(await send('/api/labs', { headers: { Cookie: cookie } }), 500, 'internal');
  assert.match(error.message, /Нещо се обърка/);
  assert.equal(logged.length, 1);
  assert.match(logged[0], /relation "labs" does not exist/);
});

test('every 4xx and 5xx we know of has a sentence in Bulgarian, never an empty or English default', async () => {
  const sentences = [];
  sentences.push((await assertCleanError(await send('/api/nothing-here'), 404, 'not_found')).message);
  sentences.push((await assertCleanError(await send('/api/auth/login', { method: 'POST', body: '{' }), 400, 'bad_request')).message);
  sentences.push((await assertCleanError(await send('/api/labs'), 401, 'unauthenticated')).message);
  for (const sentence of sentences) assert.match(sentence, /[а-яА-Я]/);
});

test('when the reply has already begun the handler leaves the ending to Express', () => {
  const failure = new Error('half way');
  let passedOn;
  errorHandler(failure, {}, { headersSent: true }, (error) => {
    passedOn = error;
  });
  assert.equal(passedOn, failure);
});
