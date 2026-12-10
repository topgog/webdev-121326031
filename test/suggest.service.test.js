// The model feature, with fake clients only: no test here ever reaches a provider.
// The fake clock says it is 2026-12-01 in Sofia.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openTestDatabase, countRows } = require('./helpers');
const { createData } = require('../src/data');
const { createBookingsService } = require('../src/services/bookings');
const { createSuggestService, createGeminiClient, clientFromEnv, MAX_SENTENCE } = require('../src/services/suggest');

const DAY = '2026-12-03';
let db;
let data;
let bookings;
let ana;
let boris;
let pcA1;
let pcA2;

const student = (id, name) => ({ id, email: `${name}@demo.test`, name, role: 'student' });
const rows = () => countRows(db, 'bookings');
const rejects = (promise, code) => assert.rejects(promise, (error) => error.code === code);

// A fake client that remembers what it was asked, and answers with whatever the test gives it.
function fake(answer) {
  const calls = [];
  return {
    calls,
    suggest: async (request) => {
      calls.push(request);
      return typeof answer === 'function' ? answer(request) : answer;
    },
  };
}
const service = (client, timeoutMs) => createSuggestService({ bookings, client, timeoutMs });

beforeEach(async () => {
  db = await openTestDatabase();
  data = createData(db);
  bookings = createBookingsService({ bookings: data.bookings, workstations: data.workstations, now: () => Date.UTC(2026, 11, 1, 12, 0, 0) });
  ana = student(await data.users.create({ email: 'ana@demo.test', name: 'ana', passwordHash: 'x', role: 'student' }), 'ana');
  boris = student(await data.users.create({ email: 'boris@demo.test', name: 'boris', passwordHash: 'x', role: 'student' }), 'boris');
  const lab = await data.labs.create('Лаборатория А');
  pcA1 = await data.labs.addWorkstation(lab, 'PC-01');
  pcA2 = await data.labs.addWorkstation(lab, 'PC-02');
});

test('AC-16 without a signed-in student the suggestion is unauthenticated, the model is not asked and nothing changes', async () => {
  const client = fake({ workstationId: pcA1, block: 1 });
  await rejects(service(client).suggest(null, { sentence: 'тиха машина', day: DAY }), 'unauthenticated');
  await rejects(service(client).suggest(undefined), 'unauthenticated');
  assert.equal(client.calls.length, 0);
  assert.equal(await rows(), 0);
});

test('AC-16 an empty, blank, non-text or too long sentence is invalid_input, and the model is not asked', async () => {
  const client = fake({ workstationId: pcA1, block: 1 });
  for (const sentence of [undefined, null, '', '   \n ', 42, ['тиха'], 'а'.repeat(MAX_SENTENCE + 1)]) {
    await rejects(service(client).suggest(ana, { sentence, day: DAY }), 'invalid_input');
  }
  await rejects(service(client).suggest(ana), 'invalid_input');
  assert.equal(client.calls.length, 0);
  assert.equal(await rows(), 0);
});

test('AC-16 a sentence of exactly the longest allowed length is accepted', async () => {
  const result = await service(fake({ workstationId: pcA1, block: 1 })).suggest(ana, { sentence: 'а'.repeat(MAX_SENTENCE), day: DAY });
  assert.equal(result.source, 'model');
});

test('AC-16 a missing, malformed or past day is invalid_input, and the model is not asked', async () => {
  const client = fake({ workstationId: pcA1, block: 1 });
  for (const day of [undefined, '', '2026-13-01', 'утре', '2026-11-30']) {
    await rejects(service(client).suggest(ana, { sentence: 'тиха машина', day }), 'invalid_input');
  }
  assert.equal(client.calls.length, 0);
  assert.equal(await rows(), 0);
});

test('a day with no workstation to offer is not_found, whatever the model would say', async () => {
  const bare = createData(await openTestDatabase());
  const empty = createBookingsService({ bookings: bare.bookings, workstations: bare.workstations, now: () => Date.UTC(2026, 11, 1, 12, 0, 0) });
  const client = fake({ workstationId: 1, block: 1 });
  await rejects(createSuggestService({ bookings: empty, client }).suggest(ana, { sentence: 'тиха машина', day: DAY }), 'not_found');
  assert.equal(client.calls.length, 0);
});

test('the model gets the trimmed sentence, the day and only the free slots, and nothing about the student', async () => {
  await bookings.book(boris, { workstationId: pcA1, day: DAY, block: 2 });
  const client = fake({ workstationId: pcA2, block: 2 });
  await service(client).suggest(ana, { sentence: '  тиха машина за трима  ', day: DAY });

  const [request] = client.calls;
  assert.deepEqual(Object.keys(request).sort(), ['day', 'sentence', 'signal', 'slots']);
  assert.equal(request.sentence, 'тиха машина за трима');
  assert.equal(request.day, DAY);
  assert.equal(request.slots.length, 11); // 2 workstations x 6 blocks, minus the one that is taken
  assert.ok(!request.slots.some((s) => s.workstationId === pcA1 && s.block === 2));
  assert.doesNotMatch(JSON.stringify(request.slots), /ana|boris|@/);
});

test('AC-17 an answer that is one of the free slots is the suggestion, marked as the model\'s', async () => {
  const result = await service(fake({ workstationId: pcA2, block: 5 })).suggest(ana, { sentence: 'следобед', day: DAY });
  assert.deepEqual(result, {
    suggestion: { workstationId: pcA2, workstation: 'PC-02', lab: 'Лаборатория А', block: 5, day: DAY },
    source: 'model',
  });
});

test('AC-17 a slot that is taken is refused, and the earliest free block is offered as the fallback', async () => {
  await bookings.book(boris, { workstationId: pcA1, day: DAY, block: 1 });
  const result = await service(fake({ workstationId: pcA1, block: 1 })).suggest(ana, { sentence: 'първия блок', day: DAY });
  assert.equal(result.source, 'fallback');
  assert.equal(result.reason, 'invalid_answer');
  assert.deepEqual([result.suggestion.workstationId, result.suggestion.block], [pcA2, 1]);
});

test('AC-17 an answer that is not a slot of the list at all is refused: no answer, wrong shape, unknown station, block 9, strings', async () => {
  for (const answer of [null, undefined, {}, [], 'PC-01', { workstationId: pcA1 }, { workstationId: 999, block: 1 }, { workstationId: pcA1, block: 9 }, { workstationId: String(pcA1), block: 1 }]) {
    const result = await service(fake(answer)).suggest(ana, { sentence: 'тиха машина', day: DAY });
    assert.equal(result.source, 'fallback');
    assert.equal(result.reason, 'invalid_answer');
  }
});

test('AC-17 the fallback is the lowest block, and the first workstation in the list on a tie', async () => {
  for (const block of [1, 2, 3]) await bookings.book(ana, { workstationId: pcA1, day: DAY, block });
  const result = await service(null).suggest(boris, { sentence: 'каквото и да е', day: DAY });
  assert.deepEqual([result.suggestion.workstationId, result.suggestion.block], [pcA2, 1]);

  const fresh = await service(null).suggest(ana, { sentence: 'каквото и да е', day: '2026-12-04' });
  assert.deepEqual([fresh.suggestion.workstationId, fresh.suggestion.block], [pcA1, 1]);
});

test('AC-17 without a client (no key) the fallback answers and says so', async () => {
  const result = await service(null).suggest(ana, { sentence: 'тиха машина', day: DAY });
  assert.equal(result.source, 'fallback');
  assert.equal(result.reason, 'no_key');
  assert.deepEqual(result.suggestion, { workstationId: pcA1, workstation: 'PC-01', lab: 'Лаборатория А', block: 1, day: DAY });
});

test('AC-17 a provider that fails is a fallback with the reason: rate limit, other refusal, not JSON, plain failure', async () => {
  const failing = (error) => ({ suggest: () => Promise.reject(error) });
  const cases = [
    [Object.assign(new Error('x'), { status: 429 }), 'rate_limited'],
    [Object.assign(new Error('x'), { status: 503 }), 'provider_error'],
    [new SyntaxError('not json'), 'invalid_answer'],
    [new Error('connection reset'), 'provider_error'],
    [undefined, 'provider_error'],
    [Object.assign(new Error('x'), { name: 'AbortError' }), 'timeout'],
  ];
  for (const [error, reason] of cases) {
    const result = await service(failing(error)).suggest(ana, { sentence: 'тиха машина', day: DAY });
    assert.equal(result.source, 'fallback');
    assert.equal(result.reason, reason);
  }
});

test('AC-17 a client that throws before it returns anything is a fallback too', async () => {
  const result = await service({ suggest: () => { throw new Error('boom'); } }).suggest(ana, { sentence: 'тиха машина', day: DAY });
  assert.deepEqual([result.source, result.reason], ['fallback', 'provider_error']);
});

test('AC-17 a provider that never answers is cut off at the timeout: a fallback, the call aborted, no hang', async () => {
  let signal;
  const silent = { suggest: (request) => { signal = request.signal; return new Promise(() => {}); } };
  const started = Date.now();
  const result = await service(silent, 40).suggest(ana, { sentence: 'тиха машина', day: DAY });
  assert.equal(result.source, 'fallback');
  assert.equal(result.reason, 'timeout');
  assert.equal(signal.aborted, true);
  assert.ok(Date.now() - started < 1000, 'it must not wait for the provider');
});

test('AC-17 a late failure after the timeout is not an unhandled rejection', async () => {
  const late = { suggest: () => new Promise((_, reject) => setTimeout(() => reject(new Error('too late')), 80)) };
  const result = await service(late, 20).suggest(ana, { sentence: 'тиха машина', day: DAY });
  assert.equal(result.reason, 'timeout');
  await new Promise((resolve) => setTimeout(resolve, 120)); // if the rejection were unhandled, the test run would fail here
});

test('AC-18 a suggestion never books: the row count is unchanged for a model answer and for every fallback', async () => {
  await service(fake({ workstationId: pcA1, block: 3 })).suggest(ana, { sentence: 'тиха машина', day: DAY });
  await service(fake({ workstationId: 999, block: 3 })).suggest(ana, { sentence: 'тиха машина', day: DAY });
  await service(null).suggest(ana, { sentence: 'тиха машина', day: DAY });
  await service({ suggest: () => Promise.reject(new Error('x')) }).suggest(ana, { sentence: 'тиха машина', day: DAY });
  assert.equal(await rows(), 0);
  assert.deepEqual(await bookings.listMine(ana), []);
});

// ---- the real client, against a fake fetch --------------------------------------------------------

const slots = [{ workstationId: 7, workstation: 'PC-07', lab: 'Лаборатория А', block: 2 }];
const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const modelSays = (text) => reply({ candidates: [{ content: { parts: [{ text }] } }] });

test('the Gemini client sends the key in a header, never in the address or the body, and returns the parsed answer', async () => {
  let seen;
  const client = createGeminiClient({
    apiKey: 'KEY-123',
    model: 'some-model',
    fetchImpl: async (url, options) => {
      seen = { url, options };
      return modelSays('{"workstationId": 7, "block": 2}');
    },
  });
  const signal = new AbortController().signal;
  const answer = await client.suggest({ sentence: 'тиха машина', day: DAY, slots, signal });

  assert.deepEqual(answer, { workstationId: 7, block: 2 });
  assert.match(seen.url, /generativelanguage\.googleapis\.com\/.*\/some-model:generateContent$/);
  assert.equal(seen.options.method, 'POST');
  assert.equal(seen.options.headers['x-goog-api-key'], 'KEY-123');
  assert.equal(seen.options.signal, signal);
  assert.ok(!seen.url.includes('KEY-123') && !seen.options.body.includes('KEY-123'));
  assert.match(seen.options.body, /7\|PC-07\|Лаборатория А\|2/);
  assert.match(seen.options.body, /тиха машина/);
});

test('the Gemini client falls back to the default model name when none is given', async () => {
  let url;
  const client = createGeminiClient({ apiKey: 'k', fetchImpl: async (u) => { url = u; return modelSays('{}'); } });
  await client.suggest({ sentence: 'x', day: DAY, slots });
  assert.match(url, /models\/gemini-3\.5-flash-lite:generateContent/);
});

test('the Gemini client turns a refusal into an error that carries the status, and bad answers into SyntaxError', async () => {
  const limited = createGeminiClient({ apiKey: 'k', fetchImpl: async () => reply({}, 429) });
  await assert.rejects(limited.suggest({ sentence: 'x', day: DAY, slots }), (error) => error.status === 429);

  const noCandidates = createGeminiClient({ apiKey: 'k', fetchImpl: async () => reply({}) });
  await assert.rejects(noCandidates.suggest({ sentence: 'x', day: DAY, slots }), SyntaxError);

  const notJson = createGeminiClient({ apiKey: 'k', fetchImpl: async () => modelSays('Вземете PC-07') });
  await assert.rejects(notJson.suggest({ sentence: 'x', day: DAY, slots }), SyntaxError);
});

test('clientFromEnv gives no client without a key, and a client that uses MODEL_NAME with one', async () => {
  assert.equal(clientFromEnv({}), null);
  assert.equal(clientFromEnv({ GEMINI_API_KEY: '' }), null);

  const original = globalThis.fetch;
  let url;
  globalThis.fetch = async (u) => { url = u; return modelSays('{}'); };
  try {
    const client = clientFromEnv({ GEMINI_API_KEY: 'k', MODEL_NAME: 'my-model' });
    await client.suggest({ sentence: 'x', day: DAY, slots });
    assert.match(url, /models\/my-model:generateContent/);
  } finally {
    globalThis.fetch = original;
  }
});

test('the sentence of the student is never written to the logs, not even when the provider fails', async () => {
  const written = [];
  const originals = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const name of Object.keys(originals)) console[name] = (...args) => written.push(args.join(' '));
  try {
    const secret = 'моят-личен-текст-123';
    await service(fake({ workstationId: pcA1, block: 1 })).suggest(ana, { sentence: secret, day: DAY });
    await service({ suggest: () => Promise.reject(new Error('provider down')) }).suggest(ana, { sentence: secret, day: DAY });
    await service(null).suggest(ana, { sentence: secret, day: DAY });
    assert.ok(!written.join('\n').includes(secret));
  } finally {
    Object.assign(console, originals);
  }
});
