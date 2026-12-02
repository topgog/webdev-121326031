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

module.exports = { requireUser, requireStaff };
