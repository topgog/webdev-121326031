function createUsersData(db) {
  return {
    // The row, or undefined.
    findByEmail: async (email) => {
      const { rows } = await db.query('SELECT id, email, name, role, password_hash FROM users WHERE email = $1', [email]);
      return rows[0];
    },
    create: async ({ email, name, passwordHash, role }) => {
      const { rows } = await db.query('INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id', [
        email,
        name,
        passwordHash,
        role,
      ]);
      return rows[0].id;
    },
    count: async () => {
      const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM users');
      return rows[0].n;
    },
  };
}

module.exports = { createUsersData };
