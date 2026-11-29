// Builds the Express app. It does NOT call listen(): server.js does that (and tests can reuse the app).
const path = require('path');
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { FRONTEND_ORIGIN } = require('./config');
const logger = require('./logger');
const { ApiError } = require('./validate');

const app = express();

// Render/Railway sit behind a proxy; this makes rate-limiting see the real client IP.
app.set('trust proxy', 1);

// CORS: only the frontend origin(s) may call us from a browser.
const allowedOrigins = FRONTEND_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins }));

// Parse JSON bodies, but refuse anything bigger than 50 kB.
app.use(express.json({ limit: '50kb' }));

// Rate limit all /api calls (the long-lived SSE stream is skipped).
app.use(
  '/api',
  rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === '/events',
    handler: (req, res) =>
      res.status(429).json({
        ok: false,
        error: { code: 'rate_limited', message: 'Too many requests, please slow down' },
      }),
  })
);

// Load a router file. If the file is missing, fail with a message that names it.
function mountRouter(relativePath) {
  const fullPath = path.join(__dirname, relativePath);
  try {
    require.resolve(fullPath);
  } catch (err) {
    throw new Error(
      `Cannot start: missing file "src/${relativePath.replace('./', '')}.js". ` +
        'It belongs to another part of the backend (Part B or C). Add it, or create a temporary stub.'
    );
  }
  // Errors INSIDE the file are not hidden: they surface normally.
  app.use('/api', require(fullPath));
}

// Mount order matters (as specified in the contract).
[
  './routes/doses',
  './routes/admin',
  './events/sse',
  './scheduler/routes',
  './routes/responses',
  './routes/alerts',
  './routes/summary',
  './routes/audio'
].forEach(mountRouter);

// Anything not matched above -> JSON 404
app.use((req, res, next) => {
  next(new ApiError(404, 'not_found', `No route for ${req.method} ${req.originalUrl}`));
});

// Central error handler: every error leaves as { ok:false, error:{ code, message } }
// (4 arguments is how Express recognises an error handler)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  let status = 500;
  let code = 'internal_error';
  let message = 'Something went wrong';

  if (err instanceof ApiError) {
    status = err.status;
    code = err.code;
    message = err.message;
  } else if (err && err.type === 'entity.parse.failed') {
    status = 400;
    code = 'invalid_json';
    message = 'Request body is not valid JSON';
  } else if (err && err.type === 'entity.too.large') {
    status = 413;
    code = 'payload_too_large';
    message = 'Request body is too large';
  } else {
    logger.error('Unhandled error:', err && err.stack ? err.stack : err);
  }

  if (res.headersSent) return next(err);
  res.status(status).json({ ok: false, error: { code, message } });
});

module.exports = app;
