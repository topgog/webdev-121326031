// Makes one account in the database DATABASE_URL names. Run by hand, once per person:
//   DATABASE_URL="$NEON_DATABASE_URL" node scripts/create-user.js you@example.com "Your Name" staff
// The password is random: it is printed here once and stored only as a hash. Signing in with Google needs none.
const { openDatabase, DatabaseError } = require('../src/data/db');
const { createData } = require('../src/data');
const { createAccountsService, ROLES } = require('../src/services/accounts');
const { ServiceError } = require('../src/services/errors');
const { loadConfig, ConfigError } = require('../src/config');

async function main() {
  const [email, name, role] = process.argv.slice(2);
  if (role === undefined) {
    console.error(`Usage: node scripts/create-user.js <email> "<name>" <${ROLES.join('|')}>`);
    process.exit(1);
  }

  const { databaseUrl } = loadConfig(process.env);
  const db = await openDatabase(databaseUrl);
  try {
    const account = await createAccountsService({ users: createData(db).users }).create({ email, name, role });
    console.log('Account made. The password is shown once and stored nowhere but as a hash:');
    console.log(`  ${account.role.padEnd(7)} ${account.email}  ${account.password}`);
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  const known = error instanceof ConfigError || error instanceof DatabaseError || error instanceof ServiceError;
  console.error(known ? error.message : error);
  process.exit(1);
});
