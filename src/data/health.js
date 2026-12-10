function createHealthData(db) {
  return {
    // Resolves when the database answers; rejects when it does not.
    ping: async () => {
      await db.query('SELECT 1');
    },
  };
}

module.exports = { createHealthData };
