// The "My bookings" page: closed to visitors, served to students, with its script.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, addUser, signIn } = require('./helpers');

let t;
before(async () => {
  t = await startApp();
  await addUser(t.data, { email: 'ana@demo.test', password: 'ana-password' });
});
after(() => t.close());

test('AC-12 a visitor who opens /bookings without signing in is redirected to /login', async () => {
  const response = await fetch(`${t.base}/bookings`, { redirect: 'manual' });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/login');
});

test('a signed-in student gets the page with the form, the list area and the script', async () => {
  const cookie = await signIn(t.base, 'ana@demo.test', 'ana-password');
  const response = await fetch(`${t.base}/bookings`, { headers: { Cookie: cookie } });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<html lang="bg">/);
  assert.match(html, /<title>Моите резервации/);
  assert.match(html, /<form id="booking-form"/);
  assert.match(html, /id="bookings-region"/);
  assert.equal((await fetch(`${t.base}/assets/bookings.js`)).status, 200);
});

test('the labs page links to the bookings page', async () => {
  const cookie = await signIn(t.base, 'ana@demo.test', 'ana-password');
  const html = await (await fetch(`${t.base}/labs`, { headers: { Cookie: cookie } })).text();
  assert.match(html, /href="\/bookings"/);
});

test('AC-1 the bookings page has the area for the free-places grid, and its script asks the availability endpoint', async () => {
  const cookie = await signIn(t.base, 'ana@demo.test', 'ana-password');
  const html = await (await fetch(`${t.base}/bookings`, { headers: { Cookie: cookie } })).text();
  assert.match(html, /id="availability-region"/);
  const script = await (await fetch(`${t.base}/assets/bookings.js`)).text();
  assert.match(script, /\/api\/availability\?day=/);
});

test('AC-18 the bookings page has the suggestion form and area, and its script books only through the booking request', async () => {
  const cookie = await signIn(t.base, 'ana@demo.test', 'ana-password');
  const html = await (await fetch(`${t.base}/bookings`, { headers: { Cookie: cookie } })).text();
  assert.match(html, /<form id="suggest-form"/);
  assert.match(html, /id="suggestion-region"/);
  const script = await (await fetch(`${t.base}/assets/bookings.js`)).text();
  assert.match(script, /\/api\/suggestions/);
  assert.equal((script.match(/fetch\('\/api\/bookings', \{/g) ?? []).length, 1, 'one POST of a booking, shared by the form and the confirm button');
});
