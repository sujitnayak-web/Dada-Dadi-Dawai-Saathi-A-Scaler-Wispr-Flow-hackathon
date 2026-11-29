/**
 * GET /summary   (full URL: GET /api/summary)
 * -> { ok:true, text, counts:{ total, taken, pending, no_response, missed }, pendingDoses:[...] }
 * Mount at "/api". The "/" path also makes it work if mounted at "/api/summary".
 */
'use strict';

const express = require('express');
const { buildSummary } = require('../services/summaryService');

const router = express.Router();

router.get(['/summary', '/'], (req, res, next) => {
  try {
    res.json({ ok: true, ...buildSummary() });
  } catch (err) {
    next(err);
  }
});

module.exports = router;