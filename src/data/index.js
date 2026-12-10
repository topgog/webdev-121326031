const { createUsersData } = require('./users');
const { createSessionsData } = require('./sessions');
const { createIdentitiesData } = require('./identities');
const { createLabsData } = require('./labs');
const { createWorkstationsData } = require('./workstations');
const { createBookingsData } = require('./bookings');
const { createHealthData } = require('./health');

// Everything the services may ask the database for, built on one open connection.
function createData(db) {
  return {
    users: createUsersData(db),
    sessions: createSessionsData(db),
    identities: createIdentitiesData(db),
    labs: createLabsData(db),
    workstations: createWorkstationsData(db),
    bookings: createBookingsData(db),
    health: createHealthData(db),
  };
}

module.exports = { createData };
