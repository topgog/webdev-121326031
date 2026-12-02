// The login page: the way in with Google, and the sentence for each way it can go back with a refusal.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('./helpers');

let t;
before(async () => {
  t = await startApp();
});
after(() => t.close());

test('AC-8 the login page has the Google link, and its script knows the code of every refusal', async () => {
  const html = await (await fetch(`${t.base}/login`)).text();
  assert.match(html, /<a id="google-link"[^>]*href="\/api\/auth\/google"/);
  const script = await (await fetch(`${t.base}/assets/login.js`)).text();
  for (const code of ['oauth_not_configured', 'oauth_denied', 'oauth_state', 'email_not_verified', 'no_account', 'already_linked', 'oauth_failed']) {
    assert.match(script, new RegExp(`${code}:`), code);
  }
});
