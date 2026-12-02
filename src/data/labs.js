function createLabsData(db) {
  const list = db.prepare(`
    SELECT l.id, l.name, COUNT(w.id) AS workstations
    FROM labs l LEFT JOIN workstations w ON w.lab_id = l.id
    GROUP BY l.id
    ORDER BY l.name`);
  const byId = db.prepare('SELECT id, name FROM labs WHERE id = ?');
  // ON CONFLICT DO NOTHING: the UNIQUE constraints (lab name; station name within a lab) decide who is first, even
  // for two requests at the same moment. Nothing inserted means the name is taken.
  const insertLab = db.prepare('INSERT INTO labs (name) VALUES (?) ON CONFLICT DO NOTHING');
  const insertWorkstation = db.prepare('INSERT INTO workstations (lab_id, name) VALUES (?, ?) ON CONFLICT DO NOTHING');

  const idOrNull = (result) => (result.changes === 0 ? null : Number(result.lastInsertRowid));

  return {
    listWithWorkstationCount: () => list.all().map((row) => ({ id: row.id, name: row.name, workstations: row.workstations })),
    findById: (id) => {
      const row = byId.get(id);
      return row && { id: row.id, name: row.name };
    },
    // The new id, or null when the name is already taken.
    create: (name) => idOrNull(insertLab.run(name)),
    addWorkstation: (labId, name) => idOrNull(insertWorkstation.run(labId, name)),
  };
}

module.exports = { createLabsData };
