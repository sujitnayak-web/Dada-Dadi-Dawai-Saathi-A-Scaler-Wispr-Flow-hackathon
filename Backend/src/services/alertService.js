/**
 * alertService: builds family alerts, saves them, emits an event, and sends
 * them through the notifier. Part B's runner calls createAlert().
 *
 * createAlert is synchronous and returns the Alert, so callers may use it with
 * or without await. A failing notifier never stops the alert from being saved.
 */
'use strict';

const { AppError } = require('./responseService');

const IST = 'Asia/Kolkata';
const KINDS = ['no_response', 'missed', 'not_yet'];
const DEFAULT_SEVERITY = { no_response: 'warning', missed: 'red', not_yet: 'info' };

/** Date -> "8:15 AM" in Indian time. */
function formatIstTime(date) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: IST,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(date)
    .replace(/[\u202f\u00a0]/g, ' ') // newer ICU uses a narrow no-break space
    .toUpperCase();
}

/** "08:00" -> "8:00 AM" (dose times are already local IST clock times). */
function formatHhmm(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!m) return String(hhmm || '');
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
}

function toDate(now) {
  if (now instanceof Date) return now;
  if (typeof now === 'string' || typeof now === 'number') {
    const d = new Date(now);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

/** Build the alert sentence. */
function buildAlertText(kind, senior, dose, nowDate) {
  const who = (senior && senior.name) || 'Dadi';
  const med = dose.medicine_name;
  if (kind === 'no_response') return `${who} did not respond for the ${med} at ${formatIstTime(nowDate)}.`;
  if (kind === 'missed') return `${who} missed the ${med} scheduled at ${formatHhmm(dose.time_hhmm)}.`;
  return `${who} asked to be reminded later for the ${med}.`; // not_yet
}

/**
 * @param {{doseId:number, kind:string, severity?:string, now?:Date|string}} args
 * @param {{repo?, bus?, notifier?, logger?}} deps
 * @returns {object} the Alert (existing one if this dose+kind already has an alert)
 */
function createAlert({ doseId, kind, severity, now } = {}, deps = {}) {
  const repo = deps.repo || require('../db/repo');
  const bus = deps.bus || require('../events/bus');
  const logger = deps.logger || require('../logger');

  if (!KINDS.includes(kind)) {
    throw new AppError('VALIDATION_ERROR', `Unknown alert kind: ${kind}`, 400);
  }

  const dose = repo.getDoseById(doseId);
  if (!dose) throw new AppError('NOT_FOUND', `Dose ${doseId} was not found.`, 404);

  // Never create a duplicate alert for the same dose + kind.
  const existing = (repo.listAlerts() || []).find(
    (a) => Number(a.dose_id !== undefined ? a.dose_id : a.doseId) === Number(dose.id) && a.kind === kind
  );
  if (existing) return existing;

  const senior = repo.getSenior();
  const nowDate = toDate(now);

  const alert = repo.insertAlert({
    doseId: dose.id,
    text: buildAlertText(kind, senior, dose, nowDate),
    severity: severity || DEFAULT_SEVERITY[kind],
    kind,
    createdAt: nowDate.toISOString(),
  });

  bus.emit('alert_created', alert);

  // Notify the family. This must never break alert creation.
  const contact = { name: senior && senior.family_name, phone: senior && senior.family_phone };
  try {
    const notifier = deps.notifier || require('../notifier').getNotifier();
    const out = notifier.send(alert, contact);
    if (out && typeof out.catch === 'function') {
      out.catch((err) => logger.error(`[alert] notifier failed: ${err.message}`));
    }
  } catch (err) {
    logger.error(`[alert] notifier failed: ${err.message}`);
  }

  return alert;
}

module.exports = { createAlert, buildAlertText, formatIstTime, formatHhmm };