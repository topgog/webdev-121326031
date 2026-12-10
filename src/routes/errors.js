const { ServiceError } = require('../services/errors');

// The status for each rule a service can report.
const STATUS = {
  invalid_input: 422,
  invalid_credentials: 401,
  unauthenticated: 401,
  forbidden: 403,
  email_not_verified: 403,
  no_account: 403,
  already_linked: 409,
  oauth_failed: 401,
  oauth_denied: 401,
  oauth_state: 400,
  oauth_not_configured: 503,
  not_found: 404,
  slot_taken: 409,
  limit_reached: 409,
};

const body = (code, message) => ({ error: { code, message } });

// Express calls this last. A person sees a sentence, never a stack trace.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // The reply has begun: only Express can end it now.
  if (res.headersSent) return next(err);
  if (err instanceof ServiceError) {
    return res.status(STATUS[err.code] ?? 400).json(body(err.code, err.message));
  }
  if (err.status === 413) return res.status(413).json(body('too_large', 'Заявката е твърде голяма.'));
  // A body that is not valid JSON. Not logged: the error carries the raw body, which may hold a password.
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json(body('bad_request', 'Заявката не може да бъде прочетена.'));
  }
  console.error(err.stack ?? err);
  return res.status(500).json(body('internal', 'Нещо се обърка. Опитайте отново.'));
}

module.exports = { errorHandler };
