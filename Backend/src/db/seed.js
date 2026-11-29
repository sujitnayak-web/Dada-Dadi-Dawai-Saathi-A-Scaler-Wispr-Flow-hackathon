// First-run data. No SQL here: it calls repo.js.
const repo = require('./repo');
const logger = require('../logger');

const SENIOR = {
  name: 'Dadi',
  language: 'hi-IN',
  family_name: 'Rohan (Son)',
  family_phone: '+910000000000', // dummy number: nothing real is ever sent
};

const MEDICINES = [
  { name: 'BP tablet', time_hhmm: '08:00' },
  { name: 'Sugar tablet', time_hhmm: '13:00' },
  { name: 'Calcium', time_hhmm: '21:00' },
];

// Runs on every start but only does something when the database is empty.
function seedIfEmpty() {
  if (!repo.isEmpty()) return false;
  repo.insertSeedData(SENIOR, MEDICINES);
  repo.createTodayDoses(new Date(), { demo: false }); // real IST times for today
  logger.info('Seeded demo senior, 3 medicines and today\'s doses');
  return true;
}

module.exports = { seedIfEmpty, SENIOR, MEDICINES };