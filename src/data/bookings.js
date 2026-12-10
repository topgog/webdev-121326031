const { inTransaction } = require('./db');

function createBookingsData(db) {
  return {
    findById: async (id) => {
      const { rows } = await db.query('SELECT id, user_id, workstation_id, day, block FROM bookings WHERE id = $1', [id]);
      return rows[0];
    },

    // Upcoming means today or later; today is passed in, so the rule about "today" stays in the service.
    listUpcomingByUser: async (userId, today) => {
      const { rows } = await db.query(
        `SELECT b.id, b.day, b.block, w.id AS workstation_id, w.name AS workstation, l.name AS lab
         FROM bookings b
         JOIN workstations w ON w.id = b.workstation_id
         JOIN labs l ON l.id = w.lab_id
         WHERE b.user_id = $1 AND b.day >= $2
         ORDER BY b.day, b.block, l.name COLLATE "C", w.name COLLATE "C"`,
        [userId, today],
      );
      return rows.map((row) => ({
        id: row.id,
        day: row.day,
        block: row.block,
        workstationId: row.workstation_id,
        workstation: row.workstation,
        lab: row.lab,
      }));
    },

    // Every workstation-and-block pair that is taken on one day, for everybody. The service turns it into a grid.
    takenOn: async (day) => {
      const { rows } = await db.query('SELECT workstation_id, block FROM bookings WHERE day = $1', [day]);
      return rows.map((row) => ({ workstationId: row.workstation_id, block: row.block }));
    },

    // One transaction: lock the user, count the user's upcoming rows, then insert. The limit is decided by the
    // service and passed in. The lock makes one user's requests take turns, so two at the same moment cannot both
    // pass the count. A slot that is already taken is refused by the UNIQUE constraint: ON CONFLICT DO NOTHING
    // inserts no row, and that is how we know.
    // Returns { status: 'created', id } | { status: 'limit' } | { status: 'taken' }.
    insertWithinLimit: ({ userId, workstationId, day, block, today, limit }) =>
      inTransaction(db, async (client) => {
        await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
        const counted = await client.query('SELECT COUNT(*)::int AS n FROM bookings WHERE user_id = $1 AND day >= $2', [userId, today]);
        if (counted.rows[0].n >= limit) return { status: 'limit' };

        const inserted = await client.query(
          `INSERT INTO bookings (user_id, workstation_id, day, block) VALUES ($1, $2, $3, $4)
           ON CONFLICT (workstation_id, day, block) DO NOTHING
           RETURNING id`,
          [userId, workstationId, day, block],
        );
        return inserted.rowCount === 0 ? { status: 'taken' } : { status: 'created', id: inserted.rows[0].id };
      }),

    remove: async (id) => {
      await db.query('DELETE FROM bookings WHERE id = $1', [id]);
    },
  };
}

module.exports = { createBookingsData };
