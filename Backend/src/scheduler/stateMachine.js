'use strict';

/**
 * PURE reminder state machine. No DB, no timers, no Date.now(), no mutation.
 *
 * DESIGN (read this first)
 * ------------------------
 * Status flow:  pending -> no_response -> missed   (taken is set by Part C)
 *
 * Per dose, evaluateDoses checks in this order (first match wins):
 *   0. taken / missed            -> terminal, never touched.
 *   4. GRACE: pending or no_response and now - scheduled_at >= graceMs
 *        -> status 'missed' + red 'missed' alert. Highest priority: emits NO
 *           reminder even if reminders never fired.
 *   -  no_response (grace not yet reached) -> nothing, just waiting for grace.
 *   N. NOT-YET PAUSE: pending and next_reminder_at is set
 *        - now <  next_reminder_at -> do nothing (silence clock is PAUSED;
 *                                    only the grace check above can act).
 *        - now >= next_reminder_at -> emit reminder, patch
 *                                    { attempts:1, last_reminded_at: now,
 *                                      next_reminder_at: null }.
 *                                    The silence clock restarts from now and
 *                                    the normal rules 2 and 3 resume.
 *   1. pending, attempts 0, now >= scheduled_at -> first reminder.
 *   2. pending, attempts 1, silence elapsed     -> second ask (attempts 2).
 *   3. pending, attempts 2, silence elapsed     -> no_response + warning alert.
 *
 * applyNotYet(dose, now, cfg) (called by Part C when the senior says "not yet")
 *   keeps the dose pending, sets attempts:1, last_reminded_at: now and
 *   next_reminder_at: now + notYetDelayMs. Because next_reminder_at is set in
 *   the future, the silence rules are paused until it arrives.
 *
 * IDEMPOTENCY: every action changes the dose so its own trigger no longer
 * matches (attempts goes up, status changes, last_reminded_at moves). Running
 * evaluateDoses again on the patched dose therefore yields no duplicate
 * reminders or alerts.
 *
 * Actions are returned in a stable order: doses sorted by scheduled_at then id;
 * within a dose, update_dose first, then emit_reminder / create_alert.
 */

/** Parse an ISO string to epoch ms, or null if empty. Always called with an argument. */
function toMs(iso) {
  return iso ? new Date(iso).getTime() : null;
}

/** Actions for "send a reminder now" with the given attempts number. */
function reminderActions(dose, nowIso, attempts, clearNext) {
  const patch = { attempts, last_reminded_at: nowIso };
  if (clearNext) patch.next_reminder_at = null;
  return [
    { type: 'update_dose', doseId: dose.id, patch },
    { type: 'emit_reminder', doseId: dose.id },
  ];
}

/** Evaluate a single dose and return its actions (possibly empty). */
function evaluateOne(nowMs, nowIso, dose, cfg) {
  // Rule 5: terminal states are never touched.
  if (dose.status !== 'pending' && dose.status !== 'no_response') return [];

  const scheduledMs = toMs(dose.scheduled_at);

  // Rule 4: grace has priority over everything else.
  if (nowMs - scheduledMs >= cfg.graceMs) {
    return [
      { type: 'update_dose', doseId: dose.id, patch: { status: 'missed' } },
      { type: 'create_alert', doseId: dose.id, kind: 'missed', severity: 'red' },
    ];
  }

  // no_response only waits for the grace period.
  if (dose.status === 'no_response') return [];

  // Rule 6: "not yet" pause. While next_reminder_at is set, nothing but grace may act.
  const nextMs = toMs(dose.next_reminder_at);
  if (nextMs !== null) {
    if (nowMs < nextMs) return [];
    return reminderActions(dose, nowIso, 1, true);
  }

  // Rule 1: first reminder.
  if (dose.attempts === 0) {
    if (nowMs >= scheduledMs) return reminderActions(dose, nowIso, 1, false);
    return [];
  }

  // Silence clock; fall back to scheduled_at if last_reminded_at is missing.
  const lastMs = toMs(dose.last_reminded_at) ?? scheduledMs;
  const silent = nowMs - lastMs >= cfg.reminderSilenceMs;

  // Rule 2: ask once more.
  if (dose.attempts === 1 && silent) return reminderActions(dose, nowIso, 2, false);

  // Rule 3: still silent after the second ask.
  if (dose.attempts === 2 && silent) {
    return [
      { type: 'update_dose', doseId: dose.id, patch: { status: 'no_response' } },
      { type: 'create_alert', doseId: dose.id, kind: 'no_response', severity: 'warning' },
    ];
  }

  return [];
}

/**
 * @param {Date} now
 * @param {object[]} doses
 * @param {{reminderSilenceMs:number, graceMs:number, notYetDelayMs:number}} cfg
 * @returns {{actions: object[]}}
 */
function evaluateDoses(now, doses, cfg) {
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  // Copy before sorting so the caller's array is never mutated.
  const sorted = [...doses].sort((a, b) => {
    const d = toMs(a.scheduled_at) - toMs(b.scheduled_at);
    return d !== 0 ? d : a.id - b.id;
  });

  const actions = [];
  for (const dose of sorted) {
    actions.push(...evaluateOne(nowMs, nowIso, dose, cfg));
  }
  return { actions };
}

/**
 * The senior said "not yet". Keep the dose pending and pause the silence clock
 * until now + notYetDelayMs. Part C applies the returned actions.
 * Terminal doses (taken / missed) get no actions.
 */
function applyNotYet(dose, now, cfg) {
  if (dose.status !== 'pending' && dose.status !== 'no_response') {
    return { actions: [] };
  }
  const nextIso = new Date(now.getTime() + cfg.notYetDelayMs).toISOString();
  return {
    actions: [
      {
        type: 'update_dose',
        doseId: dose.id,
        patch: {
          status: 'pending',
          attempts: 1,
          last_reminded_at: now.toISOString(),
          next_reminder_at: nextIso,
        },
      },
    ],
  };
}

module.exports = { evaluateDoses, applyNotYet };