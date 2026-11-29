/**
 * GET /alerts   (full URL: GET /api/alerts)  -> { ok:true, alerts:[...] } newest first.
 * Mount at "/api". The "/" path also makes it work if mounted at "/api/alerts".
 */
'use strict';

const express = require('express');
const repo = require('../db/repo');

const router = express.Router();

router.get(['/alerts', '/'], (req, res, next) => {
  try {
    res.json({ ok: true, alerts: repo.listAlerts() }); // repo returns newest first
  } catch (err) {
    next(err);
  }
});

module.exports = router;