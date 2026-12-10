const crypto = require('node:crypto');
const { ServiceError } = require('./errors');
const { isStorableText } = require('./guard');
const { hashPassword } = require('./password');

const ROLES = ['student', 'staff'];
const MAX_EMAIL = 254;
const MAX_NAME = 100;

// Makes one account with a random password. There is no sign-up page: a new database has nobody in it,
// so whoever runs the app makes the first account by hand (scripts/create-user.js) and signs in with Google.
// The password comes back once, for the person who runs the script; only its hash is stored.
function createAccountsService({ users }) {
  async function create({ email, name, role }) {
    const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!isStorableText(normalized) || !normalized.includes('@') || normalized.length > MAX_EMAIL) {
      throw new ServiceError('invalid_input', 'Въведете имейл.');
    }
    const cleanName = typeof name === 'string' ? name.trim() : '';
    if (cleanName === '' || cleanName.length > MAX_NAME || !isStorableText(cleanName)) {
      throw new ServiceError('invalid_input', `Въведете име, до ${MAX_NAME} знака.`);
    }
    if (!ROLES.includes(role)) {
      throw new ServiceError('invalid_input', `Ролята е една от: ${ROLES.join(', ')}.`);
    }
    if (await users.findByEmail(normalized)) {
      throw new ServiceError('email_taken', 'Вече има акаунт с този имейл.');
    }

    const password = crypto.randomBytes(9).toString('base64url');
    await users.create({ email: normalized, name: cleanName, passwordHash: await hashPassword(password), role });
    return { email: normalized, name: cleanName, role, password };
  }

  return { create };
}

module.exports = { createAccountsService, ROLES };
