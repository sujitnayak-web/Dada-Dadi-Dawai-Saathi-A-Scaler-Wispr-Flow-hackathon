/**
 * responseService: turns what Dadi said into a dose update + friendly reply.
 *
 * GOLDEN RULE: a dose is marked "taken" ONLY when
 *     intent === 'yes' AND confidence >= 0.75 AND followup_needed !== true
 * Anything less is NOT taken, and the reminder flow carries on.
 *
 * All dependencies are injectable (deps) so unit tests need no DB:
 *   deps = { repo, bus, interpret, now, cfg, logger, isProd, applyNotYet }
 * (isProd and applyNotYet are small extras so tests don't need config.js or
 *  Part B present. In real use they fall back to config.js / stateMachine.js.)
 */
'use strict';

const MIN_TAKEN_CONFIDENCE = 0.75;

/** Typed error. Routes map err.code === 'NOT_FOUND' to a 404 JSON response. */
class AppError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status || 500;
  }
}

/**
 * Pure safety check for the golden rule.
 * @param {{intent:string, confidence:number, followup_needed:boolean}} r
 * @returns {boolean}
 */
function isConfirmedTaken({ intent, confidence, followup_needed } = {}) {
  return (
    intent === 'yes' &&
    typeof confidence === 'number' &&
    confidence >= MIN_TAKEN_CONFIDENCE &&
    followup_needed !== true
  );
}

/** Turn a millisecond delay into friendly words, e.g. "15 minutes". */
function describeDelay(ms) {
  const secs = Math.max(1, Math.round(ms / 1000));
  if (secs < 60) return `${secs} seconds`;
  const mins = Math.round(secs / 60);
  return mins === 1 ? '1 minute' : `${mins} minutes`;
}

/** Accepts a Date, ISO string, number, or a function returning one of those. */
function toDate(now) {
  if (typeof now === 'function') return toDate(now());
  if (now instanceof Date) return now;
  if (typeof now === 'string' || typeof now === 'number') {
    const d = new Date(now);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

/** Fill in real dependencies lazily, so tests that inject everything load nothing else. */
function resolveDeps(deps) {
  return {
    repo: deps.repo || require('../db/repo'),
    bus: deps.bus || require('../events/bus'),
    interpret: deps.interpret || require('../interpret').interpret,
    cfg: deps.cfg || require('../config').cfg,
    logger: deps.logger || require('../logger'),
    isProd: deps.isProd !== undefined ? deps.isProd : require('../config').isProd,
    applyNotYet: deps.applyNotYet, // resolved lazily in the not_yet branch
    now: deps.now,
  };
}

const MESSAGES = {
  taken: 'Great, Dadi. Medicine noted as taken.',
  alreadyTaken: 'You already told me, Dadi. Your medicine is noted as taken.',
  alreadyMissed: 'That medicine time has already passed, Dadi. Your family has been told.',
  retry: 'Sorry Dadi, I did not understand. Please say yes if you took the medicine, or say not yet.',
  medical: 'Please ask your doctor or family about this.', // FIXED. Never answer medical questions.
  no: 'Okay Dadi. Please take your medicine soon. I will remind you again.',
};

/**
 * Handle one spoken reply for one dose.
 * @returns {Promise<{ok:true, dose:object, retry:boolean, message:string, intent:string|null, confidence:number|null}>}
 */
async function handleResponse(doseId, transcript, language, deps = {}) {
  const d = resolveDeps(deps);
  const nowDate = toDate(d.now);
  const nowIso = nowDate.toISOString();

  const dose = d.repo.getDoseById(doseId);
  if (!dose) throw new AppError('NOT_FOUND', `Dose ${doseId} was not found.`, 404);

  // Already finished: change nothing, do not even interpret.
  if (dose.status === 'taken' || dose.status === 'missed') {
    return {
      ok: true,
      dose,
      retry: false,
      message: dose.status === 'taken' ? MESSAGES.alreadyTaken : MESSAGES.alreadyMissed,
      intent: null,
      confidence: null,
    };
  }

  const lang = language || 'en-IN';
  const interpreted = (await d.interpret(transcript, lang, { expected_medicine: dose.medicine_name })) || {};
  const intent = interpreted.intent || 'unclear';
  const confidence = Number.isFinite(Number(interpreted.confidence)) ? Number(interpreted.confidence) : 0;
  const followupNeeded = interpreted.followup_needed === true;

  // Safe logging only (the logger redacts transcripts in production).
  if (typeof d.logger.logTranscript === 'function') d.logger.logTranscript(transcript);
  d.logger.info(`[response] dose=${dose.id} intent=${intent} confidence=${confidence} followup=${followupNeeded}`);

  let result;
  let message;
  let retry;
  let finalDose = dose;

  if (isConfirmedTaken({ intent, confidence, followup_needed: followupNeeded })) {
    // ---- TAKEN (golden rule passed) ----
    finalDose = d.repo.updateDose(dose.id, {
      status: 'taken',
      responded_at: nowIso,
      next_reminder_at: null,
    });
    d.bus.emit('dose_updated', finalDose);
    result = 'taken';
    message = MESSAGES.taken;
    retry = false;
  } else if (intent === 'medical_question') {
    // ---- MEDICAL: never answer, dose unchanged ----
    result = 'medical';
    message = MESSAGES.medical;
    retry = false;
  } else if (intent === 'not_yet' && !followupNeeded) {
    // ---- NOT YET: the state machine decides what changes ----
    const applyNotYet = d.applyNotYet || require('../scheduler/stateMachine').applyNotYet;
    const { actions } = applyNotYet(dose, nowDate, d.cfg);
    let changed = false;
    // We only apply update_dose actions. Reminders and alerts belong to Part B's runner.
    for (const action of actions || []) {
      if (action.type === 'update_dose') {
        finalDose = d.repo.updateDose(action.doseId, action.patch);
        changed = true;
      }
    }
    if (changed) d.bus.emit('dose_updated', finalDose);
    result = 'not_yet';
    message = `Okay, Dadi. I will remind you again in about ${describeDelay(d.cfg.notYetDelayMs)}.`;
    retry = false;
  } else if (intent === 'no' && !followupNeeded) {
    // ---- NO: stays pending, gentle nudge ----
    result = 'no';
    message = MESSAGES.no;
    retry = false;
  } else {
    // ---- UNCLEAR / low-confidence yes / follow-up needed: ask again ----
    result = 'retry';
    message = MESSAGES.retry;
    retry = true;
  }

  // Always write a response_log row. Never store the transcript in production.
  try {
    d.repo.insertResponseLog({
      dose_id: dose.id,
      transcript: d.isProd ? '[redacted]' : String(transcript),
      language: lang,
      intent,
      confidence,
      followup_needed: followupNeeded ? 1 : 0,
      result,
      created_at: nowIso,
    });
  } catch (err) {
    d.logger.error(`[response] could not write response_log: ${err.message}`);
  }

  return { ok: true, dose: finalDose, retry, message, intent, confidence };
}

module.exports = { handleResponse, isConfirmedTaken, AppError, MIN_TAKEN_CONFIDENCE };