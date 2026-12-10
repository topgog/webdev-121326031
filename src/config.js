// The environment, read once and checked before anything else starts. A wrong or missing variable
// stops the app with one message that names every bad variable (never its value), instead of failing
// later in some request. Which variables exist and what they do is listed in .env.example.
const MODES = ['development', 'production', 'test'];

class ConfigError extends Error {
  constructor(problems) {
    super(`The environment is not set up correctly:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

const isWebAddress = (value) => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

function loadConfig(env) {
  const problems = [];
  // An empty or blank value counts as not set: that is what an unfilled line of .env.example gives.
  const text = (name) => (typeof env[name] === 'string' ? env[name].trim() : '');

  const mode = text('NODE_ENV') || 'development';
  if (!MODES.includes(mode)) problems.push(`NODE_ENV must be one of: ${MODES.join(', ')}`);
  const production = mode === 'production';

  let port = 3000;
  if (text('PORT') !== '') {
    port = Number(text('PORT'));
    if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('PORT must be a whole number from 1 to 65535');
  }

  // The database is PostgreSQL in development and in production alike, so the address is always required.
  const databaseUrl = text('DATABASE_URL');
  if (databaseUrl === '') problems.push('DATABASE_URL is required');
  else if (!/^postgres(ql)?:\/\//.test(databaseUrl)) {
    problems.push('DATABASE_URL must be a PostgreSQL address that starts with postgres:// or postgresql://');
  }
  if (production && !text('PUBLIC_BASE_URL')) problems.push('PUBLIC_BASE_URL is required in production');
  if (text('PUBLIC_BASE_URL') && !isWebAddress(text('PUBLIC_BASE_URL'))) {
    problems.push('PUBLIC_BASE_URL must be an address that starts with http:// or https://');
  }

  // Google sign-in is optional, but never half set up.
  const googleId = Boolean(text('GOOGLE_CLIENT_ID'));
  const googleSecret = Boolean(text('GOOGLE_CLIENT_SECRET'));
  if (googleId !== googleSecret) problems.push('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together');
  if (googleId && googleSecret && !text('PUBLIC_BASE_URL')) {
    problems.push('Google sign-in needs PUBLIC_BASE_URL, the address Google sends the browser back to');
  }

  if (problems.length > 0) throw new ConfigError(problems);

  // What the app does without the optional variables: said once at start-up, so it is never a surprise.
  const notes = [];
  if (!(googleId && googleSecret)) notes.push('Google sign-in is off: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not set.');
  if (!text('GEMINI_API_KEY')) notes.push('The model is off: GEMINI_API_KEY is not set, so suggestions use the fallback rule.');
  return { production, port, databaseUrl, notes };
}

module.exports = { loadConfig, ConfigError };
