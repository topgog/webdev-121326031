function createIdentitiesData(db) {
  return {
    // The user this provider account is linked to, or undefined.
    findUser: async (provider, subject) => {
      const { rows } = await db.query(
        `SELECT u.id, u.email, u.name, u.role
         FROM identities i JOIN users u ON u.id = i.user_id
         WHERE i.provider = $1 AND i.subject = $2`,
        [provider, subject],
      );
      return rows[0];
    },
    // The provider account already linked to this user, or undefined.
    subjectOf: async (userId, provider) => {
      const { rows } = await db.query('SELECT subject FROM identities WHERE user_id = $1 AND provider = $2', [userId, provider]);
      return rows[0] && rows[0].subject;
    },
    link: async (userId, provider, subject) => {
      await db.query('INSERT INTO identities (user_id, provider, subject) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [
        userId,
        provider,
        subject,
      ]);
    },
  };
}

module.exports = { createIdentitiesData };
