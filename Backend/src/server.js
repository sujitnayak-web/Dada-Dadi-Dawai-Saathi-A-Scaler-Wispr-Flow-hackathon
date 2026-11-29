// Entry point: `npm start`
require('dotenv').config();

const { PORT, DEMO_MODE, NODE_ENV } = require('./config');
const logger = require('./logger');
const db = require('./db');

// 1) Open the database and seed it if empty
db.init();
require('./db/seed').seedIfEmpty();

// 2) Build the app and start listening
const app = require('./app');
const server = app.listen(PORT, () => {
  logger.info(`API listening on port ${PORT} (NODE_ENV=${NODE_ENV}, DEMO_MODE=${DEMO_MODE})`);
});

// 3) Start the scheduler (Part B)
let runner;
let runnerHandle;
try {
  runner = require('./scheduler/runner');
} catch (err) {
  logger.error('Could not load src/scheduler/runner.js (Part B):', err.message);
  process.exit(1);
}
runnerHandle = runner.start(); // may return nothing, a timer, or an object with stop()

// 4) Graceful shutdown (Render/Railway send SIGTERM when redeploying)
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received: shutting down`);

  // Stop the scheduler timer, whichever way Part B exposes it
  try {
    if (runner && typeof runner.stop === 'function') runner.stop();
    else if (runnerHandle && typeof runnerHandle.stop === 'function') runnerHandle.stop();
    else if (runnerHandle && typeof runnerHandle.hasRef === 'function') clearInterval(runnerHandle);
  } catch (err) {
    logger.warn('Error while stopping scheduler:', err.message);
  }

  // Stop accepting new requests, then close the database
  server.close(() => {
    db.close();
    logger.info('Shutdown complete');
    process.exit(0);
  });

  // Open SSE connections would keep the server alive forever, so end them
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections();

  // Safety net: force exit if something hangs
  setTimeout(() => {
    db.close();
    process.exit(1);
  }, 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));