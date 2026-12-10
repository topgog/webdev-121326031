function createWorkstationsData(db) {
  return {
    findById: async (id) => {
      const { rows } = await db.query(
        `SELECT w.id, w.name, l.name AS lab
         FROM workstations w JOIN labs l ON l.id = w.lab_id
         WHERE w.id = $1`,
        [id],
      );
      return rows[0];
    },
    listAll: async () => {
      const { rows } = await db.query(`
        SELECT w.id, w.name, l.name AS lab
        FROM workstations w JOIN labs l ON l.id = w.lab_id
        ORDER BY l.name COLLATE "C", w.name COLLATE "C"`);
      return rows;
    },
  };
}

module.exports = { createWorkstationsData };
