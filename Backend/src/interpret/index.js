/**
 * Interpret adapter.
 *
 * Wraps the Dawai Saathi rules + ML engine (./engine/interpret.js, pure JS, no network)
 * so the rest of the backend keeps the same call:
 *
 *     interpret(transcript, language, { expected_medicine, recognition_confidence })
 *       -> { intent, confidence, followup_needed, ... }
 *
 *   intent: 'yes' | 'not_yet' | 'unclear' | 'medical_question'
 *
 * The GOLDEN RULE (only mark "taken" for a confident yes) stays in
 * responseService.isConfirmedTaken, so this module can never weaken it.
 * On any problem we fall back to 'unclear' + followup_needed (the safe answer).
 */
'use strict';

const engine = require('./engine/interpret');

const VALID_INTENTS = new Set(['yes', 'no', 'not_yet', 'unclear', 'medical_question']);
const isProd = process.env.NODE_ENV === 'production';

const SAFE_FALLBACK = () => ({
  intent: 'unclear',
  confidence: 0,
  followup_needed: true,
});

function interpret(transcript, language, opts = {}) {
  try {
    const r = engine({
      transcript: String(transcript == null ? '' : transcript),
      language, // 'hi-IN' etc. The engine maps it to 'hi'
      expected_medicine: opts && opts.expected_medicine ? String(opts.expected_medicine) : undefined,
      recognition_confidence: opts && Number.isFinite(opts.recognition_confidence)
        ? opts.recognition_confidence
        : undefined,
    });

    if (!r || !VALID_INTENTS.has(r.intent)) return SAFE_FALLBACK();

    const out = {
      intent: r.intent,
      confidence: Number.isFinite(Number(r.confidence)) ? Number(r.confidence) : 0,
      followup_needed: r.followup_needed === true,
      medicine_mentioned: r.medicine_mentioned || null,
      language_detected: r.language_detected || null,
    };
    // "reason" quotes the transcript, so never expose it in production.
    if (!isProd) out.reason = r.reason;
    return out;
  } catch (_) {
    return SAFE_FALLBACK();
  }
}

module.exports = { interpret, info: engine.info };
