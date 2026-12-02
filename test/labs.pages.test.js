// The labs page: the form for adding is never part of the page a student receives; the script builds it only for staff.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, addUser, signIn } = require('./helpers');

let t;
before(async () => {
  t = await startApp();
  await addUser(t.data, { email: 'ana@demo.test', password: 'ana-password' });
  await addUser(t.data, { email: 'staff@demo.test', password: 'staff-password', role: 'staff' });
});
after(() => t.close());

const labsPage = async (email, password) => {
  const cookie = await signIn(t.base, email, password);
  return (await fetch(`${t.base}/labs`, { headers: { Cookie: cookie } })).text();
};

test('AC-7 a student gets a labs page with no add form in it, and so does staff: the form is built by the script', async () => {
  const forStudent = await labsPage('ana@demo.test', 'ana-password');
  const forStaff = await labsPage('staff@demo.test', 'staff-password');
  assert.equal(forStudent, forStaff);
  assert.match(forStudent, /id="staff-region"/);
  assert.doesNotMatch(forStudent, /<form|<input|<select/);
});

test('AC-7 the labs script shows the add forms only for the staff role, and sends them to the labs endpoints', async () => {
  const script = await (await fetch(`${t.base}/assets/labs.js`)).text();
  assert.match(script, /user\.role === 'staff'/);
  assert.match(script, /addRequest\('\/api\/labs', \{ name:/);
  assert.match(script, /`\/api\/labs\/\$\{labSelect\.value\}\/workstations`/);
});
