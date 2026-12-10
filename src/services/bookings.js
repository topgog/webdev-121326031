const { ServiceError } = require('./errors');
const { requireUser, isId } = require('./guard');

const MAX_UPCOMING = 3; // a student may hold at most this many bookings from today on
const BLOCKS = 6; // blocks are numbered 1 to BLOCKS
const DAY_FORMAT = /^\d{4}-\d{2}-\d{2}$/;

// "2026-12-01": a real calendar day, not 2026-02-30 and not 2026-13-01.
function isRealDay(day) {
  if (!DAY_FORMAT.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

// Today is the date in Sofia, whatever the server's own time zone is.
const sofiaDay = (nowMs) => new Date(nowMs).toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' });

function createBookingsService({ bookings, workstations, now }) {
  const today = () => sofiaDay(now());

  async function book(user, { workstationId, day, block }) {
    requireUser(user);

    if (!Number.isInteger(workstationId) || !Number.isInteger(block) || block < 1 || block > BLOCKS || typeof day !== 'string' || !isRealDay(day)) {
      throw new ServiceError('invalid_input', `Изберете станция, ден и блок от 1 до ${BLOCKS}.`);
    }
    if (day < today()) {
      throw new ServiceError('invalid_input', 'Не може да се резервира за ден в миналото.');
    }

    const workstation = isId(workstationId) ? await workstations.findById(workstationId) : undefined;
    if (!workstation) {
      throw new ServiceError('not_found', 'Няма такава работна станция.');
    }

    const result = await bookings.insertWithinLimit({ userId: user.id, workstationId, day, block, today: today(), limit: MAX_UPCOMING });
    if (result.status === 'limit') {
      throw new ServiceError('limit_reached', `Имате вече ${MAX_UPCOMING} предстоящи резервации. Отменете една, за да резервирате нова.`);
    }
    if (result.status === 'taken') {
      throw new ServiceError('slot_taken', `Станция ${workstation.name} (${workstation.lab}) е заета на ${day} за блок ${block}.`);
    }
    return { id: result.id, day, block, workstationId, workstation: workstation.name, lab: workstation.lab };
  }

  // Only the owner may cancel: a booking that exists but is somebody else's is a 403, not a 404.
  async function cancel(user, id) {
    requireUser(user);
    const booking = isId(id) ? await bookings.findById(id) : undefined;
    if (!booking) {
      throw new ServiceError('not_found', 'Няма такава резервация.');
    }
    if (booking.user_id !== user.id) {
      throw new ServiceError('forbidden', 'Можете да отменяте само собствените си резервации.');
    }
    await bookings.remove(id);
  }

  async function listMine(user) {
    requireUser(user);
    return bookings.listUpcomingByUser(user.id, today());
  }

  // What the booking form offers to choose from.
  async function listWorkstations(user) {
    requireUser(user);
    return workstations.listAll();
  }

  // For one day: every workstation with its blocks 1 to BLOCKS, each free or taken.
  async function listFree(user, day) {
    requireUser(user);
    if (typeof day !== 'string' || !isRealDay(day)) {
      throw new ServiceError('invalid_input', 'Изберете ден във формат ГГГГ-ММ-ДД.');
    }
    if (day < today()) {
      throw new ServiceError('invalid_input', 'Не може да се гледа за ден в миналото.');
    }
    const taken = new Set((await bookings.takenOn(day)).map((t) => `${t.workstationId}:${t.block}`));
    return (await workstations.listAll()).map((w) => ({
      workstationId: w.id,
      workstation: w.name,
      lab: w.lab,
      blocks: Array.from({ length: BLOCKS }, (_, i) => ({ block: i + 1, free: !taken.has(`${w.id}:${i + 1}`) })),
    }));
  }

  return { book, cancel, listMine, listWorkstations, listFree };
}

module.exports = { createBookingsService, MAX_UPCOMING, BLOCKS };
