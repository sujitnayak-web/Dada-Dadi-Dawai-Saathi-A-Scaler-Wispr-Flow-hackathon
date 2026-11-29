const express = require('express');
const repo = require('../db/repo');
const bus = require('../events/bus');
const { DEMO_MODE } = require('../config');

const router = express.Router();

// GET /api/health -> used by Render/Railway health checks
router.get('/health', (req, res) => {
  res.json({
    ok: true,
    uptime: process.uptime(),
    demoMode: DEMO_MODE,
    time: new Date().toISOString(),
  });
});

// POST /api/reset -> wipe and recreate today's doses, then tell every open screen.
// (Prototype only: in a real product this would need authentication.)
router.post('/reset', (req, res) => {
  repo.resetDemoData();
  const doses = repo.getTodayDoses(new Date().toISOString());
  doses.forEach((dose) => bus.emit('dose_updated', dose));
  res.json({ ok: true });
});

module.exports = router;