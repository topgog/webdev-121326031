const crypto = require('node:crypto');
const { ServiceError } = require('./errors');
const { requireUser, isStorableText } = require('./guard');
const { hashPassword, verifyPassword } = require('./password');

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_EMAIL = 254;
const MAX_PASSWORD = 200; // scrypt is slow on purpose: do not let anyone feed it a megabyte

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const publicUser = (row) => ({ id: row.id, email: row.email, name: row.name, role: row.role });

function createAuthService({ users, sessions, identities, now }) {
  // Hashed once, so that an unknown email costs the same time as a wrong password.
  const dummyHash = hashPassword('not-a-real-password');

  async function login(email, password) {
    const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (
      !isStorableText(normalized) ||
      !normalized.includes('@') ||
      normalized.length > MAX_EMAIL ||
      typeof password !== 'string' ||
      password.length === 0 ||
      password.length > MAX_PASSWORD
    ) {
      throw new ServiceError('invalid_input', 'Въведете имейл и парола.');
    }

    const user = await users.findByEmail(normalized);
    const passwordOk = await verifyPassword(password, user ? user.password_hash : await dummyHash);
    if (!user || !passwordOk) {
      // the same sentence for both, so the form does not reveal which emails exist
      throw new ServiceError('invalid_credentials', 'Грешен имейл или парола.');
    }

    return startSession(user);
  }

  // The same session whichever way the person proved who they are: a password or a provider.
  async function startSession(user) {
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = now() + SESSION_MS;
    await sessions.removeExpired(now());
    await sessions.create({ tokenHash: hashToken(token), userId: user.id, expiresAt });
    return { token, expiresAt, user: publicUser(user) };
  }

  // Sign-in through a provider (Google). The profile is what the provider vouched for: { subject, email, emailVerified }.
  // A known provider account signs in as its user. A new one is linked to the existing account with the same email,
  // and only when the provider says it checked that email; it never creates an account and never adds a user row.
  async function signInWithProvider(provider, profile) {
    const { subject, email, emailVerified } = profile ?? {};
    if (!isStorableText(subject) || subject === '') {
      throw new ServiceError('oauth_failed', 'Входът с Google не успя. Опитайте отново.');
    }

    let user = await identities.findUser(provider, subject);
    if (!user) {
      if (emailVerified !== true) {
        throw new ServiceError('email_not_verified', 'Google не е потвърдил имейла на този акаунт.');
      }
      const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
      user = normalized && isStorableText(normalized) ? await users.findByEmail(normalized) : undefined;
      if (!user) {
        throw new ServiceError('no_account', 'Няма акаунт с този имейл. Влезте с парола или поискайте акаунт от персонала.');
      }
      if ((await identities.subjectOf(user.id, provider)) !== undefined) {
        throw new ServiceError('already_linked', 'Към този акаунт вече е свързан друг Google акаунт.');
      }
      await identities.link(user.id, provider, subject);
    }
    return startSession(user);
  }

  // The user behind a session token, or null. Never throws: "nobody" is a normal answer.
  async function authenticate(token) {
    if (typeof token !== 'string') return null;
    const row = await sessions.findActive(hashToken(token), now());
    return row ? publicUser(row) : null;
  }

  async function logout(token) {
    if (typeof token === 'string') await sessions.remove(hashToken(token));
  }

  function currentUser(user) {
    return requireUser(user);
  }

  return { login, signInWithProvider, authenticate, logout, currentUser };
}

module.exports = { createAuthService, SESSION_MS };
