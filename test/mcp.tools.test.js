// The project's MCP tools, called the way the server calls them. The point of these tests:
// a tool obeys the same rules as the HTTP API, because it goes through the same services.
// The fake clock says it is 2026-11-19 in Sofia.
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../src/data/db');
const { createApp } = require('../src/app');
const { addUser } = require('./helpers');
const { createProjectTools } = require('../mcp-server/tools');

let db;
let services;
let token = {};
let tools;
let pc1;
let pc2;

before(async () => {
  db = openDatabase(':memory:');
  const built = createApp({ db, now: () => Date.UTC(2026, 10, 19, 12, 0, 0) });
  services = built.services;
  await addUser(built.data, { email: 'ana@demo.test', password: 'ana-password', name: 'Ана' });
  await addUser(built.data, { email: 'boris@demo.test', password: 'boris-password', name: 'Борис' });
  const lab = built.data.labs.create('Лаборатория А');
  pc1 = built.data.labs.addWorkstation(lab, 'PC-01');
  pc2 = built.data.labs.addWorkstation(lab, 'PC-02');
  token = {
    ana: (await services.auth.login('ana@demo.test', 'ana-password')).token,
    boris: (await services.auth.login('boris@demo.test', 'boris-password')).token,
  };
});

let current;
beforeEach(() => {
  db.prepare('DELETE FROM bookings').run();
  current = token.ana;
  tools = createProjectTools({ loadServices: () => services, getToken: () => current });
});

const rows = () => db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n;
const book = (workstationId, day, block) => tools.call('book_slot', { workstationId, day, block });

test('every project tool has a description and an input schema', () => {
  assert.deepEqual(tools.definitions.map((d) => d.name), ['my_bookings', 'book_slot', 'cancel_booking']);
  for (const definition of tools.definitions) {
    assert.ok(definition.description.length > 40, `${definition.name} needs a description a model can choose by`);
    assert.equal(definition.inputSchema.type, 'object');
  }
});

test('a name that is not a project tool is left to the server, even one that every object has', () => {
  assert.equal(tools.call('find_lecture', { number: 1 }), undefined);
  assert.equal(tools.call('toString', {}), undefined);
  assert.equal(tools.call('__proto__', {}), undefined);
});

test('AC-2 MCP: book_slot books a free workstation, my_bookings lists it, and a row appears', () => {
  const booked = book(pc1, '2026-11-20', 2);
  assert.equal(booked.isError, false);
  assert.match(booked.text, /PC-01/);
  assert.equal(rows(), 1);

  const listed = tools.call('my_bookings');
  assert.equal(listed.isError, false);
  assert.match(listed.text, /2026-11-20, блок 2, PC-01 \(Лаборатория А\)/);
});

test('MCP: my_bookings says so when there is nothing booked', () => {
  assert.deepEqual(tools.call('my_bookings'), { text: 'Няма предстоящи резервации.', isError: false });
});

test('AC-3 MCP: a taken slot is refused with the sentence that names the workstation, and no row is added', () => {
  current = token.ana;
  book(pc1, '2026-11-20', 2);
  current = token.boris;
  const refused = book(pc1, '2026-11-20', 2);
  assert.equal(refused.isError, true);
  assert.match(refused.text, /PC-01/);
  assert.equal(rows(), 1);
});

test('AC-4 MCP: a fourth upcoming booking is refused and the student keeps three rows', () => {
  for (const block of [1, 2, 3]) assert.equal(book(pc1, '2026-11-20', block).isError, false);
  const refused = book(pc2, '2026-11-20', 1);
  assert.equal(refused.isError, true);
  assert.match(refused.text, /3 предстоящи/);
  assert.equal(rows(), 3);
});

test('AC-5 MCP: cancel_booking removes the booking and the block can be booked by another student', () => {
  book(pc1, '2026-11-20', 2);
  const id = db.prepare('SELECT id FROM bookings').get().id;

  const cancelled = tools.call('cancel_booking', { bookingId: id });
  assert.equal(cancelled.isError, false);
  assert.equal(rows(), 0);

  current = token.boris;
  assert.equal(book(pc1, '2026-11-20', 2).isError, false);
});

test("AC-6 MCP: cancelling somebody else's booking is refused and the row stays", () => {
  book(pc1, '2026-11-20', 2);
  const id = db.prepare('SELECT id FROM bookings').get().id;

  current = token.boris;
  const refused = tools.call('cancel_booking', { bookingId: id });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /собствените си/);
  assert.equal(rows(), 1);
});

test('AC-12 MCP: without a token, or with one that is not a session, every tool is refused and nothing changes', () => {
  for (const bad of [undefined, '', 'not-a-session-token']) {
    current = bad;
    for (const result of [tools.call('my_bookings'), book(pc1, '2026-11-20', 2), tools.call('cancel_booking', { bookingId: 1 })]) {
      assert.equal(result.isError, true);
      assert.match(result.text, /Влезте/);
    }
  }
  assert.equal(rows(), 0);
});

test('AC-13 MCP: a day in the past and a block outside 1 to 6 are refused and no row is added', () => {
  assert.equal(book(pc1, '2026-11-18', 2).isError, true);
  assert.equal(book(pc1, '2026-11-20', 7).isError, true);
  assert.equal(book(pc1, '2026-11-20', 0).isError, true);
  assert.equal(rows(), 0);
});

test('AC-14 MCP: an unknown workstation and an unknown booking are refused as not found', () => {
  assert.match(book(9999, '2026-11-20', 2).text, /Няма такава работна станция/);
  assert.match(tools.call('cancel_booking', { bookingId: 9999 }).text, /Няма такава резервация/);
});

test('MCP: arguments of the wrong kind are refused by the service rules, not by a crash', () => {
  const result = tools.call('book_slot', { workstationId: 'one', day: 20261120, block: '2' });
  assert.equal(result.isError, true);
  assert.match(result.text, /Изберете станция, ден и блок/);
  assert.equal(tools.call('book_slot', null).isError, true);
  assert.equal(rows(), 0);
});

test('MCP: an unexpected failure is a generic sentence for the model, never the error itself', () => {
  const broken = createProjectTools({
    loadServices: () => {
      throw new Error('secret detail: /home/user/data/lab-booking.db is locked');
    },
  });
  const original = console.error;
  console.error = () => {};
  try {
    const result = broken.call('my_bookings');
    assert.equal(result.isError, true);
    assert.doesNotMatch(result.text, /secret|locked|home/);
  } finally {
    console.error = original;
  }
});

test('MCP: the token is read from MCP_TOKEN when none is given', async () => {
  const before = process.env.MCP_TOKEN;
  process.env.MCP_TOKEN = token.ana;
  try {
    const viaEnv = createProjectTools({ loadServices: () => services });
    assert.equal(viaEnv.call('my_bookings').isError, false);
    process.env.MCP_TOKEN = 'wrong';
    assert.equal(viaEnv.call('my_bookings').isError, true);
  } finally {
    if (before === undefined) delete process.env.MCP_TOKEN;
    else process.env.MCP_TOKEN = before;
  }
});
