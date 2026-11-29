/**
 * POST /doses/:id/response   (full URL: POST /api/doses/:id/response)
 *
 * Body: { "transcript": "haan le li", "language": "hi-IN" }   (language optional)
 *
 * Mounting: the contract path is /doses/:id/response, so mount this router at
 * "/api". The extra "/:id/response" path makes it also work if Part A mounts
 * it at "/api/doses".
 */
'use strict';

const express = require('express');
const repo = require('../db/repo');
const { handleResponse } = require('../services/responseService');

const router = express.Router();

// The interpret engine supports 11 languages.
const ALLOWED_LANGUAGES = [
  'hi-IN', 'en-IN', 'bn-IN', 'ta-IN', 'te-IN', 'mr-IN',
  'gu-IN', 'kn-IN', 'ml-IN', 'pa-IN', 'or-IN',
];
const MAX_TRANSCRIPT = 500;

function fail(res, status, code, message) {
  return res.status(status).json({ ok: false, error: { code, message } });
}

router.post(['/doses/:id/response', '/:id/response'], async (req, res, next) => {
  try {
    // --- validate id: positive integer ---
    const rawId = String(req.params.id);
    const id = Number(rawId);
    if (!/^[1-9]\d*$/.test(rawId) || !Number.isSafeInteger(id)) {
      return fail(res, 400, 'VALIDATION_ERROR', 'Dose id must be a positive integer.');
    }

    const body = req.body || {};

    // --- validate transcript: string, trimmed, 1..500 chars ---
    if (typeof body.transcript !== 'string') {
      return fail(res, 400, 'VALIDATION_ERROR', 'transcript must be a string.');
    }
    const transcript = body.transcript.trim();
    if (transcript.length === 0) {
      return fail(res, 400, 'VALIDATION_ERROR', 'transcript must not be empty.');
    }
    if (transcript.length > MAX_TRANSCRIPT) {
      return fail(res, 400, 'VALIDATION_ERROR', `transcript must be at most ${MAX_TRANSCRIPT} characters.`);
    }

    // --- validate language: whitelist; default to the senior's language ---
    let language = body.language;
    if (language === undefined || language === null || language === '') {
      const senior = repo.getSenior();
      language = (senior && senior.language) || 'hi-IN';
    } else if (typeof language !== 'string' || !ALLOWED_LANGUAGES.includes(language)) {
      return fail(res, 400, 'VALIDATION_ERROR', `language must be one of: ${ALLOWED_LANGUAGES.join(', ')}.`);
    }

    const result = await handleResponse(id, transcript, language);
    return res.json(result);
  } catch (err) {
    if (err && err.code === 'NOT_FOUND') {
      return fail(res, 404, 'NOT_FOUND', err.message);
    }
    return next(err); // central JSON error handler (Part A)
  }
});

module.exports = router;