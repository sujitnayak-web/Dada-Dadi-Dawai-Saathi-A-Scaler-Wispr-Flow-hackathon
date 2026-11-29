// Central place for all settings. Everything else imports from here.
const path = require('path');
require('dotenv').config(); // safe to call twice; loads .env into process.env

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProd = NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
const DEMO_MODE = String(process.env.DEMO_MODE || 'false').toLowerCase() === 'true';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'dadi.db');

// Scheduler timings in milliseconds.
//  reminderSilenceMs: how long we wait for a reply after a reminder
//  graceMs:           how long after the dose time before it is marked "missed"
//  notYetDelayMs:     delay before re-reminding after she says "not yet"
const cfg = DEMO_MODE
  ? { reminderSilenceMs: 5000, graceMs: 20000, notYetDelayMs: 15000 }
  : { reminderSilenceMs: 20000, graceMs: 3600000, notYetDelayMs: 900000 };

// How often the scheduler runner calls tick()
const tickMs = DEMO_MODE ? 1000 : 30000;

module.exports = { PORT, FRONTEND_ORIGIN, DEMO_MODE, NODE_ENV, DB_PATH, isProd, cfg, tickMs };