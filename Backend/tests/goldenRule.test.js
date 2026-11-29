/**
 * Golden rule + alert text + summary text tests.
 * Uses fake dependencies only: no database, no other parts needed.
 * Run:  node --test tests/goldenRule.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { handleResponse, isConfirmedTaken } = require('../src/services/responseService');
const { createAlert } = require('../src/services/alertService');
const { buildSummary } = require('../src/services/summaryService');

const NOW = new Date('2026-11-25T03:00:00.000Z');
const CFG = { reminderSilenceMs: 600000, graceMs: 1800000, notYetDelayMs: 900000 }; // 15 min
const silentLogger = { info() {}, warn() {}, error() {}, logTranscript() {} };

function makeDose(overrides = {}) {
  return {
    id: 1, medicine_id: 1, senior_id: 1, medicine_name: 'BP tablet',
    time_hhmm: '08:00', date_local: '2026-11-25', scheduled_at: '2026-11-25T02:30:00.000Z',
    status: 'pending', attempts: 1, last_reminded_at: null, next_reminder_at: null, responded_at: null,
    ...overrides,
  };
}

/** Build fake deps for handleResponse and a state object to inspect afterwards. */
function harness(interpretResult, { dose = makeDose(), isProd = false } = {}) {
  const state = { dose, updates: [], events: [], logs: [], notYetCalls: 0 };
  const deps = {
    repo: {
      getDoseById: (id) => (id === state.dose.id ? { ...state.dose } : null),
      updateDose: (id, patch) => {
        state.updates.push({ id, patch });
        state.dose = { ...state.dose, ...patch };
        return { ...state.dose };
      },
      insertResponseLog: (row) => { state.logs.push(row); },
    },
    bus: { emit: (name, payload) => state.events.push({ name, payload }) },
    interpret: async () => interpretResult,
    applyNotYet: (d, now, cfg) => {
      state.notYetCalls += 1;
      return {
        actions: [{
          type: 'update_dose', doseId: d.id,
          patch: { next_reminder_at: new Date(now.getTime() + cfg.notYetDelayMs).toISOString() },
        }],
      };
    },
    now: () => NOW,
    cfg: CFG,
    logger: silentLogger,
    isProd,
  };
  return { deps, state };
}

// ---------------------------------------------------------------- golden rule

test('isConfirmedTaken: pure rule', () => {
  assert.equal(isConfirmedTaken({ intent: 'yes', confidence: 0.75, followup_needed: false }), true);
  assert.equal(isConfirmedTaken({ intent: 'yes', confidence: 0.74, followup_needed: false }), false);
  assert.equal(isConfirmedTaken({ intent: 'yes', confidence: 0.95, followup_needed: true }), false);
  assert.equal(isConfirmedTaken({ intent: 'no', confidence: 0.99, followup_needed: false }), false);
});

test('yes at 0.74 is NOT taken (retry)', async () => {
  const { deps, state } = harness({ intent: 'yes', confidence: 0.74, followup_needed: false });
  const res = await handleResponse(1, 'haan', 'hi-IN', deps);
  assert.equal(res.retry, true);
  assert.equal(res.dose.status, 'pending');
  assert.equal(state.updates.length, 0);
  assert.equal(state.logs[0].result, 'retry');
});

test('yes at 0.75 IS taken', async () => {
  const { deps, state } = harness({ intent: 'yes', confidence: 0.75, followup_needed: false });
  const res = await handleResponse(1, 'haan', 'hi-IN', deps);
  assert.equal(res.dose.status, 'taken');
  assert.equal(res.retry, false);
  assert.equal(state.updates[0].patch.next_reminder_at, null);
  assert.equal(state.updates[0].patch.responded_at, NOW.toISOString());
  assert.equal(state.events[0].name, 'dose_updated');
  assert.equal(state.events[0].payload.status, 'taken');
  assert.equal(state.logs[0].result, 'taken');
});

test('yes at 0.9 with followup_needed true is NOT taken and retry is true', async () => {
  const { deps, state } = harness({ intent: 'yes', confidence: 0.9, followup_needed: true });
  const res = await handleResponse(1, 'haan shayad', 'hi-IN', deps);
  assert.equal(res.retry, true);
  assert.equal(res.dose.status, 'pending');
  assert.equal(state.updates.length, 0);
});

test('yes at 0.9 is taken', async () => {
  const { deps } = harness({ intent: 'yes', confidence: 0.9, followup_needed: false });
  const res = await handleResponse(1, 'yes', 'en-IN', deps);
  assert.equal(res.ok, true);
  assert.equal(res.dose.status, 'taken');
  assert.equal(res.message, 'Great, Dadi. Medicine noted as taken.');
});

// ------------------------------------------------------------- other intents

test('not_yet keeps the dose pending and calls applyNotYet', async () => {
  const { deps, state } = harness({ intent: 'not_yet', confidence: 0.9, followup_needed: false });
  const res = await handleResponse(1, 'abhi nahi', 'hi-IN', deps);
  assert.equal(state.notYetCalls, 1);
  assert.equal(res.dose.status, 'pending');
  assert.equal(res.retry, false);
  assert.equal(state.updates.length, 1);
  assert.equal(state.events[0].name, 'dose_updated');
  assert.match(res.message, /15 minutes/);
  assert.equal(state.logs[0].result, 'not_yet');
});

test('medical_question returns the fixed safe message and leaves the dose unchanged', async () => {
  const { deps, state } = harness({ intent: 'medical_question', confidence: 0.9, followup_needed: false });
  const res = await handleResponse(1, 'can I take two tablets?', 'en-IN', deps);
  assert.equal(res.message, 'Please ask your doctor or family about this.');
  assert.equal(res.retry, false);
  assert.equal(state.updates.length, 0);
  assert.equal(state.events.length, 0);
  assert.equal(state.logs[0].result, 'medical');
});

test('unclear returns retry true', async () => {
  const { deps, state } = harness({ intent: 'unclear', confidence: 0.3, followup_needed: true });
  const res = await handleResponse(1, 'hmm blah', 'en-IN', deps);
  assert.equal(res.retry, true);
  assert.equal(state.updates.length, 0);
});

test('no stays pending', async () => {
  const { deps, state } = harness({ intent: 'no', confidence: 0.9, followup_needed: false });
  const res = await handleResponse(1, 'nahi', 'hi-IN', deps);
  assert.equal(res.dose.status, 'pending');
  assert.equal(res.retry, false);
  assert.equal(state.updates.length, 0);
  assert.equal(state.logs[0].result, 'no');
});

test('already-taken dose is left alone', async () => {
  const { deps, state } = harness(
    { intent: 'yes', confidence: 0.9, followup_needed: false },
    { dose: makeDose({ status: 'taken' }) }
  );
  const res = await handleResponse(1, 'haan', 'hi-IN', deps);
  assert.equal(res.ok, true);
  assert.equal(res.retry, false);
  assert.equal(state.updates.length, 0);
  assert.equal(state.events.length, 0);
});

test('missing dose throws a typed NOT_FOUND error', async () => {
  const { deps } = harness({ intent: 'yes', confidence: 0.9, followup_needed: false });
  await assert.rejects(() => handleResponse(999, 'haan', 'hi-IN', deps), { code: 'NOT_FOUND' });
});

test('transcript is redacted in the log when isProd', async () => {
  const prod = harness({ intent: 'yes', confidence: 0.9, followup_needed: false }, { isProd: true });
  await handleResponse(1, 'haan le li', 'hi-IN', prod.deps);
  assert.equal(prod.state.logs[0].transcript, '[redacted]');

  const dev = harness({ intent: 'yes', confidence: 0.9, followup_needed: false }, { isProd: false });
  await handleResponse(1, 'haan le li', 'hi-IN', dev.deps);
  assert.equal(dev.state.logs[0].transcript, 'haan le li');
});

// --------------------------------------------------------------- alertService

function alertHarness({ existing = [], notifierThrows = false } = {}) {
  const state = { inserted: [], events: [], sent: [], errors: [] };
  const deps = {
    repo: {
      getDoseById: () => makeDose(),
      getSenior: () => ({ id: 1, name: 'Dadi', language: 'hi-IN', family_name: 'Rohan', family_phone: '+910000000000' }),
      listAlerts: () => existing.concat(state.inserted),
      insertAlert: (a) => {
        const row = { id: state.inserted.length + 1, dose_id: a.doseId, text: a.text, severity: a.severity, kind: a.kind, created_at: a.createdAt };
        state.inserted.push(row);
        return row;
      },
    },
    bus: { emit: (name, payload) => state.events.push({ name, payload }) },
    notifier: {
      send: (alert, contact) => {
        if (notifierThrows) throw new Error('boom');
        state.sent.push({ alert, contact });
      },
    },
    logger: { info() {}, warn() {}, error: (m) => state.errors.push(m), logTranscript() {} },
  };
  return { deps, state };
}

test('alert text: no_response uses the alert time in IST (02:45 UTC = 8:15 AM)', () => {
  const { deps, state } = alertHarness();
  const alert = createAlert(
    { doseId: 1, kind: 'no_response', severity: 'warning', now: new Date('2026-11-25T02:45:00.000Z') },
    deps
  );
  assert.equal(alert.text, 'Dadi did not respond for the BP tablet at 8:15 AM.');
  assert.equal(state.events[0].name, 'alert_created');
  assert.equal(state.sent[0].contact.name, 'Rohan');
});

test('alert text: missed uses the dose time', () => {
  const { deps } = alertHarness();
  const alert = createAlert(
    { doseId: 1, kind: 'missed', severity: 'red', now: new Date('2026-11-25T03:30:00.000Z') },
    deps
  );
  assert.equal(alert.text, 'Dadi missed the BP tablet scheduled at 8:00 AM.');
});

test('alert: duplicate dose+kind is not created again', () => {
  const { deps, state } = alertHarness();
  const first = createAlert({ doseId: 1, kind: 'missed', severity: 'red', now: NOW }, deps);
  const second = createAlert({ doseId: 1, kind: 'missed', severity: 'red', now: NOW }, deps);
  assert.equal(state.inserted.length, 1);
  assert.equal(second.id, first.id);
});

test('alert: a throwing notifier is logged and the alert is still returned', () => {
  const { deps, state } = alertHarness({ notifierThrows: true });
  const alert = createAlert({ doseId: 1, kind: 'no_response', severity: 'warning', now: NOW }, deps);
  assert.ok(alert && alert.id);
  assert.equal(state.errors.length, 1);
});

// ------------------------------------------------------------- summaryService

test('summary: 2 of 3 taken, 9 PM tablet pending', () => {
  const doses = [
    makeDose({ id: 1, time_hhmm: '08:00', status: 'taken' }),
    makeDose({ id: 2, time_hhmm: '14:00', status: 'taken' }),
    makeDose({ id: 3, time_hhmm: '21:00', status: 'pending' }),
  ];
  const out = buildSummary({ repo: { getTodayDoses: () => doses }, now: NOW });
  assert.equal(out.text, 'Dadi took 2 of 3 medicines today. The 9 PM tablet is pending.');
  assert.deepEqual(out.counts, { total: 3, taken: 2, pending: 1, no_response: 0, missed: 0 });
  assert.equal(out.pendingDoses.length, 1);
});

test('summary: all taken, none taken, and missed wording', () => {
  const all = [makeDose({ id: 1, status: 'taken' }), makeDose({ id: 2, time_hhmm: '14:00', status: 'taken' }), makeDose({ id: 3, time_hhmm: '21:00', status: 'taken' })];
  assert.equal(buildSummary({ repo: { getTodayDoses: () => all } }).text, 'Dadi took all 3 medicines today.');

  const none = [makeDose({ id: 1, status: 'pending' }), makeDose({ id: 2, time_hhmm: '14:00', status: 'pending' })];
  assert.equal(
    buildSummary({ repo: { getTodayDoses: () => none } }).text,
    'Dadi has not taken any of the 2 medicines yet. The 8 AM and 2 PM tablets are pending.'
  );

  const missed = [makeDose({ id: 1, status: 'missed' }), makeDose({ id: 2, time_hhmm: '21:00', status: 'taken' })];
  assert.equal(
    buildSummary({ repo: { getTodayDoses: () => missed } }).text,
    'Dadi took 1 of 2 medicines today. The 8 AM tablet was missed.'
  );
});