const { ServiceError } = require('./errors');

// The one place that says "you must be signed in". Every service that needs a user calls it.
function requireUser(user) {
  if (!user) throw new ServiceError('unauthenticated', 'Влезте в профила си.');
  return user;
}

// Staff only: no user is 401, a student is 403. The caller's role is read from the user the session gave, never from the request.
function requireStaff(user) {
  requireUser(user);
  if (user.role !== 'staff') throw new ServiceError('forbidden', 'Само персоналът може да добавя лаборатории и работни станции.');
  return user;
}

// An id the database can hold: a whole number from 1 to the largest INTEGER. Anything else cannot belong to a row,
// so a service answers "not found" without asking the database a question it cannot parse.
const MAX_ID = 2147483647;
const isId = (value) => Number.isInteger(value) && value >= 1 && value <= MAX_ID;

// Text the database can store: PostgreSQL refuses a NUL character in text, and no real email or name has one.
const isStorableText = (value) => typeof value === 'string' && !value.includes('\u0000');

module.exports = { requireUser, requireStaff, isId, isStorableText };
