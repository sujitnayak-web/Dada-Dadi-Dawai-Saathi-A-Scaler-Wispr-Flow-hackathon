'use strict';

const express = require('express');
const repo = require('../db/repo');
const bus = require('../events/bus');

const router = express.Router();

/**
 * POST /reminders/simulate (mounted under /api)
 * Forces a reminder for the next eligible dose, for demos.
 * Eligible = status pending AND (attempts 0, OR attempts >= 1 with next_reminder_at set).
 */
router.post('/reminders/simulate', (req, res) => {
  try {
    const candidates = repo
      .getPendingOrActiveDoses()
      .filter(
        (d) =>
          d.status === 'pending' &&
          (d.attempts === 0 || (d.attempts >= 1 && d.next_reminder_at))
      )
      .sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at) || a.id - b.id);

    const next = candidates[0];
    if (!next) {
      return res.status(404).json({
        ok: false,
        error: { code: 'NO_PENDING_DOSE', message: 'No pending dose to remind.' },
      });
    }

    const dose = repo.updateDose(next.id, {
      attempts: 1,
      last_reminded_at: new Date().toISOString(),
      next_reminder_at: null,
    });

    bus.emit('reminder_due', dose);
    bus.emit('dose_updated', dose);
    return res.json({ ok: true, dose });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: 'Could not simulate reminder.' },
    });
  }
});

module.exports = router;