const toWorkstation = (row) => ({ id: row.id, name: row.name, lab: row.lab });

function createWorkstationsData(db) {
  const byId = db.prepare(`
    SELECT w.id, w.name, l.name AS lab
    FROM workstations w JOIN labs l ON l.id = w.lab_id
    WHERE w.id = ?`);
  const all = db.prepare(`
    SELECT w.id, w.name, l.name AS lab
    FROM workstations w JOIN labs l ON l.id = w.lab_id
    ORDER BY l.name, w.name`);

  return {
    findById: (id) => {
      const row = byId.get(id);
      return row && toWorkstation(row);
    },
    listAll: () => all.all().map(toWorkstation),
  };
}

module.exports = { createWorkstationsData };
