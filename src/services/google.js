// Sign-in with Google: the authorization code flow, on the server, with `state` and PKCE.
// Google is named in this file and nowhere else. What it vouches for (an id, an email, whether the email is verified)
// goes to auth.signInWithProvider, which decides what that means for an account.
//
// The redirect address to register at console.cloud.google.com is PUBLIC_BASE_URL + /api/auth/google/callback.
// The client secret stays on the server: it is read from the environment and is never sent to the browser.
const crypto = require('node:crypto');
const { ServiceError } = require('./errors');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const TIMEOUT_MS = 5000;
const CALLBACK_PATH = '/api/auth/google/callback';
const PROVIDER = 'google';

// The provider-facing part. fetchImpl and now are parameters so a test never reaches Google.
function createGoogleClient({ clientId, clientSecret, redirectUri, fetchImpl, now = Date.now, timeoutMs = TIMEOUT_MS }) {
  const send = fetchImpl ?? fetch;
  return {
    authorizationUrl({ state, codeChallenge }) {
      const query = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email', // the id and the email: nothing else is asked for
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        prompt: 'select_account',
      });
      return `${AUTH_URL}?${query}`;
    },

    // Trades the code for the id token, straight from Google over TLS with the client secret, then reads what it says.
    // The token comes from the token endpoint itself, not from the browser, so its claims are checked, not its signature.
    async exchange({ code, codeVerifier }) {
      const response = await send(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
          code_verifier: codeVerifier,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`Google answered ${response.status}`);
      const { id_token: idToken } = await response.json();
      const parts = typeof idToken === 'string' ? idToken.split('.') : [];
      if (parts.length !== 3) throw new Error('Google sent no id token');
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (!ISSUERS.includes(claims.iss)) throw new Error('the id token is from another issuer');
      if (claims.aud !== clientId) throw new Error('the id token is for another client');
      if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now()) throw new Error('the id token has expired');
      return {
        subject: claims.sub,
        email: claims.email,
        emailVerified: claims.email_verified === true || claims.email_verified === 'true',
      };
    },
  };
}

// No id, secret or public address, no client: the page then says that Google sign-in is not set up.
function clientFromEnv(env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.PUBLIC_BASE_URL) return null;
  return createGoogleClient({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: `${env.PUBLIC_BASE_URL.replace(/\/+$/, '')}${CALLBACK_PATH}`,
  });
}

const randomToken = () => crypto.randomBytes(32).toString('base64url');
const sameText = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// The two steps of the flow and the rules between them. The route only moves the saved value into a cookie and back.
function createGoogleSignIn({ client, auth }) {
  // Step 1: a fresh state and PKCE verifier, and where to send the browser. `saved` is kept in a short-lived cookie.
  function begin() {
    if (!client) throw new ServiceError('oauth_not_configured', 'Входът с Google не е настроен.');
    const state = randomToken();
    const verifier = randomToken();
    const codeChallenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    return { url: client.authorizationUrl({ state, codeChallenge }), saved: `${state}.${verifier}` };
  }

  // Step 2: Google sent the browser back. Only a request that carries the state this browser started with is accepted.
  async function complete({ query, saved }) {
    if (!client) throw new ServiceError('oauth_not_configured', 'Входът с Google не е настроен.');
    const [state, verifier] = typeof saved === 'string' ? saved.split('.') : [];
    const given = query && query.state;
    if (!state || !verifier || typeof given !== 'string' || !sameText(given, state)) {
      throw new ServiceError('oauth_state', 'Опитът за вход изтече или не е започнат от тази страница. Опитайте отново.');
    }
    if (query.error) throw new ServiceError('oauth_denied', 'Влизането с Google беше отказано.');
    if (typeof query.code !== 'string' || query.code === '') {
      throw new ServiceError('oauth_failed', 'Входът с Google не успя. Опитайте отново.');
    }

    let profile;
    try {
      profile = await client.exchange({ code: query.code, codeVerifier: verifier });
    } catch (error) {
      console.error(`Google sign-in failed: ${error.message}`); // a sentence of ours: never the code, the secret or the token
      throw new ServiceError('oauth_failed', 'Входът с Google не успя. Опитайте отново.');
    }
    return auth.signInWithProvider(PROVIDER, profile);
  }

  return { begin, complete };
}

module.exports = { createGoogleClient, createGoogleSignIn, clientFromEnv, CALLBACK_PATH };
