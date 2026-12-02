function createIdentitiesData(db) {
  const userOf = db.prepare(`
    SELECT u.id, u.email, u.name, u.role
    FROM identities i JOIN users u ON u.id = i.user_id
    WHERE i.provider = ? AND i.subject = ?`);
  const subjectOf = db.prepare('SELECT subject FROM identities WHERE user_id = ? AND provider = ?');
  const insert = db.prepare('INSERT INTO identities (user_id, provider, subject) VALUES (?, ?, ?) ON CONFLICT DO NOTHING');

  return {
    // The user this provider account is linked to, or undefined.
    findUser: (provider, subject) => {
      const row = userOf.get(provider, subject);
      return row && { id: row.id, email: row.email, name: row.name, role: row.role };
    },
    // The provider account already linked to this user, or undefined.
    subjectOf: (userId, provider) => {
      const row = subjectOf.get(userId, provider);
      return row && row.subject;
    },
    link: (userId, provider, subject) => {
      insert.run(userId, provider, subject);
    },
  };
}

module.exports = { createIdentitiesData };
