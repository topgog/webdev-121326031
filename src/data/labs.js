// "C" collation: names sort by their characters, the same on every machine, whatever language the database server uses.
function createLabsData(db) {
  // ON CONFLICT DO NOTHING: the UNIQUE constraints (lab name; station name within a lab) decide who is first, even
  // for two requests at the same moment. Nothing inserted means the name is taken.
  const idOrNull = ({ rows }) => (rows.length === 0 ? null : rows[0].id);

  return {
    listWithWorkstationCount: async () => {
      const { rows } = await db.query(`
        SELECT l.id, l.name, COUNT(w.id)::int AS workstations
        FROM labs l LEFT JOIN workstations w ON w.lab_id = l.id
        GROUP BY l.id
        ORDER BY l.name COLLATE "C"`);
      return rows;
    },
    findById: async (id) => {
      const { rows } = await db.query('SELECT id, name FROM labs WHERE id = $1', [id]);
      return rows[0];
    },
    // The new id, or null when the name is already taken.
    create: async (name) => idOrNull(await db.query('INSERT INTO labs (name) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id', [name])),
    addWorkstation: async (labId, name) =>
      idOrNull(await db.query('INSERT INTO workstations (lab_id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id', [labId, name])),
  };
}

module.exports = { createLabsData };
