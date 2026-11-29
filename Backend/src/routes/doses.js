const express = require('express');
const repo = require('../db/repo');
const { ApiError, requireInt } = require('../validate');

const router = express.Router();

// GET /api/doses/today -> { ok:true, date, doses:[...] }
// (defined BEFORE /:id so "today" is not read as an id)
router.get('/doses/today', (req, res) => {
  const now = new Date();
  const doses = repo.getTodayDoses(now.toISOString());
  res.json({ ok: true, date: repo.istDateString(now), doses });
});

// GET /api/doses/:id -> { ok:true, dose }   (small extra, handy for debugging)
router.get('/doses/:id', (req, res) => {
  const id = requireInt(req.params.id, 'id');
  const dose = repo.getDoseById(id);
  if (!dose) throw new ApiError(404, 'dose_not_found', `No dose with id ${id}`);
  res.json({ ok: true, dose });
});

module.exports = router;