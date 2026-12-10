const express = require('express');
const { join } = require('node:path');
const { createData } = require('./data');
const { createAuthService } = require('./services/auth');
const { createLabsService } = require('./services/labs');
const { createBookingsService } = require('./services/bookings');
const { createSuggestService, clientFromEnv } = require('./services/suggest');
const { createHealthService } = require('./services/health');
const { createGoogleSignIn, clientFromEnv: googleClientFromEnv } = require('./services/google');
const { sessionMiddleware } = require('./routes/session');
const { healthRoutes } = require('./routes/health');
const { authRoutes } = require('./routes/auth');
const { labsRoutes } = require('./routes/labs');
const { bookingsRoutes } = require('./routes/bookings');
const { workstationsRoutes } = require('./routes/workstations');
const { availabilityRoutes } = require('./routes/availability');
const { suggestionsRoutes } = require('./routes/suggestions');
const { pageRoutes } = require('./routes/pages');
const { errorHandler } = require('./routes/errors');

// Wires the layers together: database connection -> data -> services -> routes.
// db is an open connection; now is the clock (a test passes a fake one).
// suggestClient is the model client: by default the real one when the key is set in the environment, null otherwise.
// googleClient is the same for Google sign-in: real when its id, secret and public address are set, null otherwise.
// A test passes a fake client or null, so no test ever reaches a provider.
function createApp({ db, now = Date.now, production = false, suggestClient = clientFromEnv(process.env), googleClient = googleClientFromEnv(process.env) }) {
  const data = createData(db);
  const auth = createAuthService({ users: data.users, sessions: data.sessions, identities: data.identities, now });
  const google = createGoogleSignIn({ client: googleClient, auth });
  const labs = createLabsService({ labs: data.labs });
  const bookings = createBookingsService({ bookings: data.bookings, workstations: data.workstations, now });
  const suggest = createSuggestService({ bookings, client: suggestClient });
  const health = createHealthService({ health: data.health });

  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Cache-Control': 'no-store',
    });
    next();
  });

  // Before the session check and the body parser: the platform's question needs neither a cookie nor a body.
  app.use(healthRoutes({ health }));

  app.use('/assets', express.static(join(__dirname, 'web', 'assets'), { index: false, setHeaders: (res) => res.set('Cache-Control', 'no-cache') }));
  app.use(express.json({ limit: '10kb' }));
  app.use(sessionMiddleware(auth));

  app.use('/api/auth', authRoutes({ auth, google, secure: production }));
  app.use('/api/labs', labsRoutes({ labs }));
  app.use('/api/bookings', bookingsRoutes({ bookings }));
  app.use('/api/workstations', workstationsRoutes({ bookings }));
  app.use('/api/availability', availabilityRoutes({ bookings }));
  app.use('/api/suggestions', suggestionsRoutes({ suggest }));
  app.use(pageRoutes());

  app.use((req, res) => res.status(404).json({ error: { code: 'not_found', message: 'Няма такава страница.' } }));
  app.use(errorHandler);

  return { app, data, services: { auth, labs, bookings, suggest, google, health } };
}

module.exports = { createApp };
