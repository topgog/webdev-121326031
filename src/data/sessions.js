function createSessionsData(db) {
  return {
    create: async ({ tokenHash, userId, expiresAt }) => {
      await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [tokenHash, userId, expiresAt]);
    },
    // The user the token belongs to while it has not expired, or undefined.
    findActive: async (tokenHash, nowMs) => {
      const { rows } = await db.query(
        `SELECT u.id, u.email, u.name, u.role
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > $2`,
        [tokenHash, nowMs],
      );
      return rows[0];
    },
    remove: async (tokenHash) => {
      await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    },
    removeExpired: async (nowMs) => {
      await db.query('DELETE FROM sessions WHERE expires_at <= $1', [nowMs]);
    },
  };
}

module.exports = { createSessionsData };
