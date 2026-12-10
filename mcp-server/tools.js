// The project's MCP tools. One set of rules, two front doors: every tool here calls the same
// service function as the HTTP route does, so it obeys the same rules. No tool reaches the
// database itself, and none keeps a rule of its own.
const { ServiceError } = require('../src/services/errors');

// What the model reads when it decides which tool to call.
const definitions = [
  {
    name: 'list_free_slots',
    description:
      'List the free workstation and block pairs for one day, with the workstation ids that book_slot needs. Use it first when asked what is available, or before booking. A day in the past or not written as YYYY-MM-DD is refused.',
    inputSchema: {
      type: 'object',
      properties: { day: { type: 'string', description: 'The day as YYYY-MM-DD, for example 2026-12-03' } },
      required: ['day'],
    },
  },
  {
    name: 'my_bookings',
    description:
      "List the signed-in student's upcoming workstation bookings: id, day, block (1 to 6), workstation and lab. Use it when asked what the student has booked, or to find the id of a booking before cancelling it.",
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'book_slot',
    description:
      'Book one workstation for one block of one day for the signed-in student. Refuses, with a sentence that says why, a slot that is already taken, a day in the past, a block outside 1 to 6, or a fourth upcoming booking.',
    inputSchema: {
      type: 'object',
      properties: {
        workstationId: { type: 'integer', description: 'Id of the workstation, as list_free_slots shows it' },
        day: { type: 'string', description: 'The day as YYYY-MM-DD, for example 2026-12-03' },
        block: { type: 'integer', description: 'Block number, 1 to 6' },
      },
      required: ['workstationId', 'day', 'block'],
    },
  },
  {
    name: 'cancel_booking',
    description:
      "Cancel one of the signed-in student's own bookings by its id and free the block for others. Refuses a booking that belongs to somebody else.",
    inputSchema: {
      type: 'object',
      properties: { bookingId: { type: 'integer', description: 'Id of the booking, as my_bookings shows it' } },
      required: ['bookingId'],
    },
  },
];

const describe = (b) => `#${b.id}: ${b.day}, блок ${b.block}, ${b.workstation} (${b.lab})`;

// Each handler gets the services, the user behind the token (or null), and the tool arguments.
// It returns the text the model reads. A broken rule is thrown by the service, not checked here.
const handlers = {
  list_free_slots: async ({ bookings }, user, args) => {
    const lines = (await bookings.listFree(user, args.day))
      .map((w) => ({ w, free: w.blocks.filter((b) => b.free).map((b) => b.block) }))
      .filter(({ free }) => free.length > 0)
      .map(({ w, free }) => `${w.workstation} (${w.lab}), id ${w.workstationId}: свободни блокове ${free.join(', ')}`);
    return lines.length === 0 ? `Няма свободни места за ${args.day}.` : lines.join('\n');
  },
  my_bookings: async ({ bookings }, user) => {
    const list = await bookings.listMine(user);
    return list.length === 0 ? 'Няма предстоящи резервации.' : list.map(describe).join('\n');
  },
  book_slot: async ({ bookings }, user, args) =>
    `Резервирано ${describe(await bookings.book(user, { workstationId: args.workstationId, day: args.day, block: args.block }))}`,
  cancel_booking: async ({ bookings }, user, args) => {
    await bookings.cancel(user, args.bookingId);
    return 'Резервацията е отменена, блокът е свободен.';
  },
};

// The same wiring as src/index.js, opened only when the first project tool is called, so the
// lecture tools and the protocol check start without touching the database.
async function openProjectServices() {
  const { openDatabase } = require('../src/data/db');
  const { createApp } = require('../src/app');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set, so the project tools cannot reach the database');
  return createApp({ db: await openDatabase(url), now: Date.now, production: false }).services;
}

// loadServices and getToken are parameters so a test can use a throwaway database and a chosen user.
// The caller is whoever the session token (MCP_TOKEN) belongs to: it may do what that person may do.
function createProjectTools({ loadServices = openProjectServices, getToken = () => process.env.MCP_TOKEN } = {}) {
  let loading;
  // Opened once, even when two calls arrive together. A failed start is forgotten, so the next call tries again.
  const getServices = () => {
    loading ||= Promise.resolve()
      .then(() => loadServices())
      .catch((error) => {
        loading = undefined;
        throw error;
      });
    return loading;
  };

  async function run(name, args) {
    try {
      const services = await getServices();
      const user = await services.auth.authenticate(getToken());
      return { text: await handlers[name](services, user, args ?? {}), isError: false };
    } catch (error) {
      if (error instanceof ServiceError) return { text: error.message, isError: true };
      console.error(error); // stderr only: stdout belongs to the protocol
      return { text: 'Нещо се обърка. Опитайте отново.', isError: true };
    }
  }

  // undefined at once when the name is not a project tool; otherwise a promise of { text, isError }.
  function call(name, args = {}) {
    return Object.hasOwn(handlers, name) ? run(name, args) : undefined;
  }

  return { definitions, call };
}

module.exports = { createProjectTools };
