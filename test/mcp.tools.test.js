// The project's MCP tools, called the way the server calls them. The point of these tests:
// a tool obeys the same rules as the HTTP API, because it goes through the same services.
// The fake clock says it is 2026-11-19 in Sofia.
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { addUser, openTestDatabase, countRows } = require('./helpers');
const { createProjectTools } = require('../mcp-server/tools');

let db;
let services;
let token = {};
let tools;
let pc1;
let pc2;

before(async () => {
  db = await openTestDatabase();
  const built = createApp({ db, now: () => Date.UTC(2026, 10, 19, 12, 0, 0) });
  services = built.services;
  await addUser(built.data, { email: 'ana@demo.test', password: 'ana-password', name: 'Ана' });
  await addUser(built.data, { email: 'boris@demo.test', password: 'boris-password', name: 'Борис' });
  const lab = await built.data.labs.create('Лаборатория А');
  pc1 = await built.data.labs.addWorkstation(lab, 'PC-01');
  pc2 = await built.data.labs.addWorkstation(lab, 'PC-02');
  token = {
    ana: (await services.auth.login('ana@demo.test', 'ana-password')).token,
    boris: (await services.auth.login('boris@demo.test', 'boris-password')).token,
  };
});

let current;
beforeEach(async () => {
  await db.query('DELETE FROM bookings');
  current = token.ana;
  tools = createProjectTools({ loadServices: () => services, getToken: () => current });
});

const rows = () => countRows(db, 'bookings');
const book = (workstationId, day, block) => tools.call('book_slot', { workstationId, day, block });

test('every project tool has a description and an input schema', async () => {
  assert.deepEqual(tools.definitions.map((d) => d.name), ['list_free_slots', 'my_bookings', 'book_slot', 'cancel_booking']);
  for (const definition of tools.definitions) {
    assert.ok(definition.description.length > 40, `${definition.name} needs a description a model can choose by`);
    assert.equal(definition.inputSchema.type, 'object');
  }
});

test('a name that is not a project tool is left to the server, even one that every object has', async () => {
  assert.equal(await tools.call('find_lecture', { number: 1 }), undefined);
  assert.equal(await tools.call('toString', {}), undefined);
  assert.equal(await tools.call('__proto__', {}), undefined);
});

test('AC-2 MCP: book_slot books a free workstation, my_bookings lists it, and a row appears', async () => {
  const booked = await book(pc1, '2026-11-20', 2);
  assert.equal(booked.isError, false);
  assert.match(booked.text, /PC-01/);
  assert.equal(await rows(), 1);

  const listed = await tools.call('my_bookings');
  assert.equal(listed.isError, false);
  assert.match(listed.text, /2026-11-20, блок 2, PC-01 \(Лаборатория А\)/);
});

test('AC-1 MCP: list_free_slots shows the free blocks of every workstation with the id book_slot needs, and drops a booked one', async () => {
  const empty = await tools.call('list_free_slots', { day: '2026-11-20' });
  assert.equal(empty.isError, false);
  assert.match(empty.text, new RegExp(`PC-01 \\(Лаборатория А\\), id ${pc1}: свободни блокове 1, 2, 3, 4, 5, 6`));
  assert.match(empty.text, new RegExp(`PC-02 \\(Лаборатория А\\), id ${pc2}: свободни блокове 1, 2, 3, 4, 5, 6`));

  await book(pc1, '2026-11-20', 2);
  current = token.boris;
  const after = await tools.call('list_free_slots', { day: '2026-11-20' });
  assert.match(after.text, new RegExp(`id ${pc1}: свободни блокове 1, 3, 4, 5, 6`));
  assert.match(after.text, new RegExp(`id ${pc2}: свободни блокове 1, 2, 3, 4, 5, 6`));
});

test('AC-1 MCP: when there is nothing to book the answer says so instead of an empty reply', async () => {
  // A student may hold three bookings, so a full day cannot be built with two students: use a database with no workstations.
  const built = createApp({ db: await openTestDatabase(), now: () => Date.UTC(2026, 10, 19, 12, 0, 0) });
  await addUser(built.data, { email: 'eva@demo.test', password: 'eva-password', name: 'Ева' });
  const { token: evaToken } = await built.services.auth.login('eva@demo.test', 'eva-password');
  const bare = createProjectTools({ loadServices: () => built.services, getToken: () => evaToken });
  assert.deepEqual(await bare.call('list_free_slots', { day: '2026-11-20' }), { text: 'Няма свободни места за 2026-11-20.', isError: false });
});

test('AC-15 MCP: list_free_slots without a token is refused, and a bad or past day is refused, with nothing changed', async () => {
  current = undefined;
  const anonymous = await tools.call('list_free_slots', { day: '2026-11-20' });
  assert.equal(anonymous.isError, true);
  assert.match(anonymous.text, /Влезте/);

  current = token.ana;
  for (const day of [undefined, '2026-13-01', 'tomorrow', '2026-11-18']) {
    assert.equal((await tools.call('list_free_slots', { day })).isError, true);
  }
  assert.equal(await rows(), 0);
});

test('MCP: my_bookings says so when there is nothing booked', async () => {
  assert.deepEqual(await tools.call('my_bookings'), { text: 'Няма предстоящи резервации.', isError: false });
});

test('AC-3 MCP: a taken slot is refused with the sentence that names the workstation, and no row is added', async () => {
  current = token.ana;
  await book(pc1, '2026-11-20', 2);
  current = token.boris;
  const refused = await book(pc1, '2026-11-20', 2);
  assert.equal(refused.isError, true);
  assert.match(refused.text, /PC-01/);
  assert.equal(await rows(), 1);
});

test('AC-4 MCP: a fourth upcoming booking is refused and the student keeps three rows', async () => {
  for (const block of [1, 2, 3]) assert.equal((await book(pc1, '2026-11-20', block)).isError, false);
  const refused = await book(pc2, '2026-11-20', 1);
  assert.equal(refused.isError, true);
  assert.match(refused.text, /3 предстоящи/);
  assert.equal(await rows(), 3);
});

test('AC-5 MCP: cancel_booking removes the booking and the block can be booked by another student', async () => {
  await book(pc1, '2026-11-20', 2);
  const { id } = (await db.query('SELECT id FROM bookings')).rows[0];

  const cancelled = await tools.call('cancel_booking', { bookingId: id });
  assert.equal(cancelled.isError, false);
  assert.equal(await rows(), 0);

  current = token.boris;
  assert.equal((await book(pc1, '2026-11-20', 2)).isError, false);
});

test("AC-6 MCP: cancelling somebody else's booking is refused and the row stays", async () => {
  await book(pc1, '2026-11-20', 2);
  const { id } = (await db.query('SELECT id FROM bookings')).rows[0];

  current = token.boris;
  const refused = await tools.call('cancel_booking', { bookingId: id });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /собствените си/);
  assert.equal(await rows(), 1);
});

test('AC-12 MCP: without a token, or with one that is not a session, every tool is refused and nothing changes', async () => {
  for (const bad of [undefined, '', 'not-a-session-token']) {
    current = bad;
    for (const result of [await tools.call('my_bookings'), await book(pc1, '2026-11-20', 2), await tools.call('cancel_booking', { bookingId: 1 })]) {
      assert.equal(result.isError, true);
      assert.match(result.text, /Влезте/);
    }
  }
  assert.equal(await rows(), 0);
});

test('AC-13 MCP: a day in the past and a block outside 1 to 6 are refused and no row is added', async () => {
  assert.equal((await book(pc1, '2026-11-18', 2)).isError, true);
  assert.equal((await book(pc1, '2026-11-20', 7)).isError, true);
  assert.equal((await book(pc1, '2026-11-20', 0)).isError, true);
  assert.equal(await rows(), 0);
});

test('AC-14 MCP: an unknown workstation and an unknown booking are refused as not found', async () => {
  assert.match((await book(9999, '2026-11-20', 2)).text, /Няма такава работна станция/);
  assert.match((await tools.call('cancel_booking', { bookingId: 9999 })).text, /Няма такава резервация/);
});

test('MCP: arguments of the wrong kind are refused by the service rules, not by a crash', async () => {
  const result = await tools.call('book_slot', { workstationId: 'one', day: 20261120, block: '2' });
  assert.equal(result.isError, true);
  assert.match(result.text, /Изберете станция, ден и блок/);
  assert.equal((await tools.call('book_slot', null)).isError, true);
  assert.equal(await rows(), 0);
});

test('MCP: an unexpected failure is a generic sentence for the model, never the error itself', async () => {
  const broken = createProjectTools({
    loadServices: () => {
      throw new Error('secret detail: /home/user/data/lab-booking.db is locked');
    },
  });
  const original = console.error;
  console.error = () => {};
  try {
    const result = await broken.call('my_bookings');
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
    assert.equal((await viaEnv.call('my_bookings')).isError, false);
    process.env.MCP_TOKEN = 'wrong';
    assert.equal((await viaEnv.call('my_bookings')).isError, true);
  } finally {
    if (before === undefined) delete process.env.MCP_TOKEN;
    else process.env.MCP_TOKEN = before;
  }
});

test('MCP: the services are opened once for calls that arrive together, and a failed start is tried again', async () => {
  let opened = 0;
  const flaky = createProjectTools({
    loadServices: async () => {
      opened += 1;
      if (opened === 1) throw new Error('the database is down');
      return services;
    },
    getToken: () => token.ana,
  });
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal((await flaky.call('my_bookings')).isError, true, 'the first start fails');
  } finally {
    console.error = original;
  }
  const together = await Promise.all([flaky.call('my_bookings'), flaky.call('my_bookings'), flaky.call('my_bookings')]);
  assert.deepEqual(together.map((r) => r.isError), [false, false, false]);
  assert.equal(opened, 2, 'one failed start, then one start for all three calls');
});
