const { Router } = require('express');
const { ServiceError } = require('../services/errors');
const { COOKIE, readCookie, cookieOptions } = require('./session');

// The state and the PKCE verifier of a sign-in that has started, kept for ten minutes and only for the Google routes.
const OAUTH_COOKIE = 'google_oauth';
const oauthCookie = (secure) => ({ httpOnly: true, sameSite: 'lax', secure, path: '/api/auth/google' });

function authRoutes({ auth, google, secure }) {
  const router = Router();

  router.post('/login', async (req, res) => {
    const { email, password } = req.body ?? {};
    const session = await auth.login(email, password);
    res.cookie(COOKIE, session.token, cookieOptions({ secure, expiresAt: session.expiresAt }));
    res.json({ user: session.user });
  });

  router.post('/logout', async (req, res) => {
    await auth.logout(req.sessionToken);
    res.clearCookie(COOKIE, cookieOptions({ secure }));
    res.status(204).end();
  });

  router.get('/me', (req, res) => {
    res.json({ user: auth.currentUser(req.user) });
  });

  // These two are page navigations, not fetches: a failure is a redirect to /login with the code of the rule that was
  // broken (one of a fixed list the login page knows), never text taken from the request.
  const backToLogin = (res, error) => {
    if (!(error instanceof ServiceError)) throw error;
    res.redirect(`/login?google=${error.code}`);
  };

  router.get('/google', (req, res) => {
    try {
      const { url, saved } = google.begin();
      res.cookie(OAUTH_COOKIE, saved, { ...oauthCookie(secure), maxAge: 10 * 60 * 1000 });
      res.redirect(url);
    } catch (error) {
      backToLogin(res, error);
    }
  });

  router.get('/google/callback', async (req, res) => {
    const saved = readCookie(req.headers.cookie, OAUTH_COOKIE);
    res.clearCookie(OAUTH_COOKIE, oauthCookie(secure)); // the browser forgets the state, whatever the outcome
    try {
      const session = await google.complete({ query: req.query, saved });
      res.cookie(COOKIE, session.token, cookieOptions({ secure, expiresAt: session.expiresAt }));
      res.redirect('/labs');
    } catch (error) {
      backToLogin(res, error);
    }
  });

  return router;
}

module.exports = { authRoutes };
