// Manual seeding:  npm run seed          (seed only if empty)
//                  npm run seed -- --reset  (also wipe and recreate today's doses)
require('dotenv').config();

const db = require('../src/db');
const repo = require('../src/db/repo');
const { seedIfEmpty } = require('../src/db/seed');

db.init();
const seeded = seedIfEmpty();
console.log(seeded ? 'Database was empty: seeded.' : 'Database already has data: nothing seeded.');

if (process.argv.includes('--reset')) {
  repo.resetDemoData();
  console.log('Demo data reset: fresh pending doses created for today.');
}

db.close();
