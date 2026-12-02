function createBookingsData(db) {
  const byId = db.prepare('SELECT id, user_id, workstation_id, day, block FROM bookings WHERE id = ?');
  const upcoming = db.prepare(`
    SELECT b.id, b.day, b.block, w.id AS workstation_id, w.name AS workstation, l.name AS lab
    FROM bookings b
    JOIN workstations w ON w.id = b.workstation_id
    JOIN labs l ON l.id = w.lab_id
    WHERE b.user_id = ? AND b.day >= ?
    ORDER BY b.day, b.block, l.name, w.name`);
  const countUpcoming = db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE user_id = ? AND day >= ?');
  const takenOnDay = db.prepare('SELECT workstation_id, block FROM bookings WHERE day = ?');
  const insert = db.prepare(`
    INSERT INTO bookings (user_id, workstation_id, day, block) VALUES (?, ?, ?, ?)
    ON CONFLICT (workstation_id, day, block) DO NOTHING`);
  const remove = db.prepare('DELETE FROM bookings WHERE id = ?');

  return {
    findById: (id) => {
      const row = byId.get(id);
      return row && { id: row.id, user_id: row.user_id, workstation_id: row.workstation_id, day: row.day, block: row.block };
    },

    // Upcoming means today or later; today is passed in, so the rule about "today" stays in the service.
    listUpcomingByUser: (userId, today) =>
      upcoming.all(userId, today).map((row) => ({
        id: row.id,
        day: row.day,
        block: row.block,
        workstationId: row.workstation_id,
        workstation: row.workstation,
        lab: row.lab,
      })),

    // Every workstation-and-block pair that is taken on one day, for everybody. The service turns it into a grid.
    takenOn: (day) => takenOnDay.all(day).map((row) => ({ workstationId: row.workstation_id, block: row.block })),

    // One transaction: count the user's upcoming rows, then insert. The limit is decided by the
    // service and passed in. A slot that is already taken is refused by the UNIQUE constraint:
    // ON CONFLICT DO NOTHING changes no row, and that is how we know.
    // Returns { status: 'created', id } | { status: 'limit' } | { status: 'taken' }.
    insertWithinLimit: ({ userId, workstationId, day, block, today, limit }) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        let outcome;
        if (countUpcoming.get(userId, today).n >= limit) {
          outcome = { status: 'limit' };
        } else {
          const result = insert.run(userId, workstationId, day, block);
          outcome = result.changes === 0 ? { status: 'taken' } : { status: 'created', id: Number(result.lastInsertRowid) };
        }
        db.exec('COMMIT');
        return outcome;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    remove: (id) => {
      remove.run(id);
    },
  };
}

module.exports = { createBookingsData };
