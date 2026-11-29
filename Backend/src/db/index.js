// Opens the SQLite database once and shares it. NO queries live here (they live in repo.js).
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { DB_PATH } = require('../config');
const logger = require('../logger');

let db = null;

// Open the file, turn on WAL mode and create tables if they are missing.
function init() {
  if (db) return db;

  // Make sure the folder exists (skip for in-memory databases)
  if (DB_PATH !== ':memory:') {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  }

  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');   // faster, safer for a web server
  db.pragma('foreign_keys = ON');

  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  db.exec(schema);

  logger.info(`Database ready at ${DB_PATH}`);
  return db;
}

// Everyone else calls this to get the database.
function getDb() {
  return db || init();
}

function close() {
  if (db) {
    db.close();
    db = null;
  }
}

module.exports = { init, getDb, close };