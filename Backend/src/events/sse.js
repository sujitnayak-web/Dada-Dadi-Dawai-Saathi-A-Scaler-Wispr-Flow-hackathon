// Server-Sent Events: lets the browser receive live updates over one open HTTP connection.
// Mounted under /api, so the full URL is GET /api/events
const express = require('express');
const bus = require('./bus');

const router = express.Router();

const EVENT_NAMES = ['reminder_due', 'dose_updated', 'alert_created'];
const HEARTBEAT_MS = 15000;

router.get('/events', (req, res) => {
  // Headers that make the browser treat this as an event stream
  res.status(200).set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // stops nginx-style proxies from buffering the stream
  });
  res.flushHeaders();

  // Initial comment so the client knows it is connected (lines starting with ":" are comments)
  res.write(': connected\n\n');

  // For each bus event, write it in SSE format: "event: <name>\ndata: <json>\n\n"
  const listeners = EVENT_NAMES.map((name) => {
    const handler = (payload) => {
      res.write(`event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`);
    };
    bus.on(name, handler);
    return { name, handler };
  });

  // Heartbeat keeps the connection alive through proxies
  const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), HEARTBEAT_MS);

  // When the browser goes away, clean up so we do not leak listeners or timers
  req.on('close', () => {
    clearInterval(heartbeat);
    listeners.forEach(({ name, handler }) => bus.off(name, handler));
  });
});

module.exports = router;