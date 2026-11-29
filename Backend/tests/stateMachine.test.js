'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { evaluateDoses, applyNotYet } = require('../src/scheduler/stateMachine');
const runner = require('../src/scheduler/runner');

// Demo values
const cfg = { reminderSilenceMs: 5000, graceMs: 20000, notYetDelayMs: 15000 };

const T0 = new Date('2026-01-10T03:30:00.000Z'); // scheduled time
const at = (sec) => new Date(T0.getTime() + sec * 1000);

function makeDose(over = {}) {
  return {
    id: 1, medicine_id: 1, senior_id: 1, medicine_name: 'Metformin', time_hhmm: '09:00',
    date_local: '2026-01-10', scheduled_at: T0.toISOString(), status: 'pending',
    attempts: 0, last_reminded_at: null, next_reminder_at: null, responded_at: null,
    ...over,
  };
}

/** Simulates repo updates: returns a new dose with every update_dose patch applied. */
function applyPatches(dose, actions) {
  let out = { ...dose };
  for (const a of actions) {
    if (a.type === 'update_dose' && a.doseId === dose.id) out = { ...out, ...a.patch };
  }
  return out;
}

const types = (actions) => actions.map((a) => a.type);
const alerts = (actions) => actions.filter((a) => a.type === 'create_alert');

function deepFreeze(o) {
  Object.values(o).forEach((v) => { if (v && typeof v === 'object') deepFreeze(v); });
  return Object.freeze(o);
}

test('on-time reminder', () => {
  const { actions } = evaluateDoses(at(0), [makeDose()], cfg);
  assert.deepStrictEqual(types(actions), ['update_dose', 'emit_reminder']);
  assert.deepStrictEqual(actions[0].patch, { attempts: 1, last_reminded_at: at(0).toISOString() });
  assert.strictEqual(actions[0].patch.status, undefined); // stays pending
});

test('before-time does nothing', () => {
  assert.deepStrictEqual(evaluateDoses(at(-1), [makeDose()], cfg).actions, []);
});

test('first silence -> second ask', () => {
  const d = makeDose({ attempts: 1, last_reminded_at: at(0).toISOString() });
  assert.deepStrictEqual(evaluateDoses(at(4), [d], cfg).actions, []); // not yet silent enough
  const { actions } = evaluateDoses(at(5), [d], cfg);
  assert.deepStrictEqual(actions[0].patch, { attempts: 2, last_reminded_at: at(5).toISOString() });
  assert.strictEqual(actions[1].type, 'emit_reminder');
});

test('second silence -> no_response + warning alert', () => {
  const d = makeDose({ attempts: 2, last_reminded_at: at(5).toISOString() });
  const { actions } = evaluateDoses(at(10), [d], cfg);
  assert.deepStrictEqual(actions[0].patch, { status: 'no_response' });
  assert.deepStrictEqual(alerts(actions), [
    { type: 'create_alert', doseId: 1, kind: 'no_response', severity: 'warning' },
  ]);
});

test('grace -> missed + red alert', () => {
  const d = makeDose({ status: 'no_response', attempts: 2, last_reminded_at: at(5).toISOString() });
  const { actions } = evaluateDoses(at(20), [d], cfg);
  assert.deepStrictEqual(actions[0].patch, { status: 'missed' });
  assert.deepStrictEqual(alerts(actions), [
    { type: 'create_alert', doseId: 1, kind: 'missed', severity: 'red' },
  ]);
});

test('missed even if reminders never fired (no reminder emitted)', () => {
  const { actions } = evaluateDoses(at(25), [makeDose()], cfg);
  assert.deepStrictEqual(types(actions), ['update_dose', 'create_alert']);
  assert.strictEqual(actions[1].kind, 'missed');
  assert.ok(!types(actions).includes('emit_reminder'));
});

test('not_yet delay: nothing before next_reminder_at, reminder after', () => {
  const asked = makeDose({ attempts: 1, last_reminded_at: at(0).toISOString() });
  const { actions: ny } = applyNotYet(asked, at(3), cfg);
  assert.deepStrictEqual(ny[0].patch, {
    status: 'pending', attempts: 1,
    last_reminded_at: at(3).toISOString(), next_reminder_at: at(18).toISOString(),
  });
  const paused = applyPatches(asked, ny);
  // Silence (5s) has long passed since last_reminded_at, but the clock is paused.
  assert.deepStrictEqual(evaluateDoses(at(10), [paused], cfg).actions, []);
  assert.deepStrictEqual(evaluateDoses(at(17), [paused], cfg).actions, []);
  const { actions } = evaluateDoses(at(18), [paused], cfg);
  assert.deepStrictEqual(actions[0].patch, {
    attempts: 1, last_reminded_at: at(18).toISOString(), next_reminder_at: null,
  });
  assert.strictEqual(actions[1].type, 'emit_reminder');
});

test('not_yet pause does not block the grace check', () => {
  const paused = makeDose({ attempts: 1, last_reminded_at: at(3).toISOString(), next_reminder_at: at(40).toISOString() });
  const { actions } = evaluateDoses(at(20), [paused], cfg);
  assert.strictEqual(actions[0].patch.status, 'missed');
  assert.strictEqual(alerts(actions)[0].kind, 'missed');
});

test('not_yet resets silence clock', () => {
  const longGrace = { ...cfg, graceMs: 60000 };
  let d = makeDose({ attempts: 1, last_reminded_at: at(0).toISOString() });
  d = applyPatches(d, applyNotYet(d, at(3), longGrace).actions);
  d = applyPatches(d, evaluateDoses(at(18), [d], longGrace).actions); // reminder fires
  assert.strictEqual(d.attempts, 1);
  assert.deepStrictEqual(evaluateDoses(at(22), [d], longGrace).actions, []); // silence restarted at 18
  const { actions } = evaluateDoses(at(23), [d], longGrace);
  assert.strictEqual(actions[0].patch.attempts, 2); // second ask only after a fresh 5s
});

test('idempotency: re-running after applying patches creates no duplicates', () => {
  let d = makeDose();
  const steps = [0, 5, 10, 20];
  let totalAlerts = [];
  let totalReminders = 0;
  for (const s of steps) {
    // Run each tick twice with the same time; the second run must be a no-op.
    const first = evaluateDoses(at(s), [d], cfg).actions;
    d = applyPatches(d, first);
    const second = evaluateDoses(at(s), [d], cfg).actions;
    assert.deepStrictEqual(second, [], `second run at +${s}s should do nothing`);
    totalAlerts = totalAlerts.concat(alerts(first));
    totalReminders += first.filter((a) => a.type === 'emit_reminder').length;
  }
  assert.strictEqual(d.status, 'missed');
  assert.strictEqual(totalReminders, 2);
  assert.deepStrictEqual(totalAlerts.map((a) => a.kind), ['no_response', 'missed']);
});

test('taken dose never changes', () => {
  const d = makeDose({ status: 'taken', attempts: 1, responded_at: at(2).toISOString() });
  for (const s of [0, 10, 100]) assert.deepStrictEqual(evaluateDoses(at(s), [d], cfg).actions, []);
  assert.deepStrictEqual(applyNotYet(d, at(5), cfg).actions, []);
});

test('missed dose never changes', () => {
  const d = makeDose({ status: 'missed' });
  for (const s of [0, 10, 100]) assert.deepStrictEqual(evaluateDoses(at(s), [d], cfg).actions, []);
});

test('inputs are not mutated', () => {
  const doses = deepFreeze([
    makeDose({ id: 2 }),
    makeDose({ id: 1, attempts: 2, last_reminded_at: at(5).toISOString() }),
  ]);
  const before = JSON.stringify(doses);
  evaluateDoses(at(10), doses, cfg);      // would throw in strict mode if mutated
  applyNotYet(doses[0], at(10), cfg);
  assert.strictEqual(JSON.stringify(doses), before);
});

test('actions come in a stable order (scheduled_at, then id)', () => {
  const a = makeDose({ id: 5, scheduled_at: at(-4).toISOString() });
  const b = makeDose({ id: 3, scheduled_at: at(-4).toISOString() });
  const c = makeDose({ id: 9, scheduled_at: at(-8).toISOString() });
  const { actions } = evaluateDoses(at(0), [a, b, c], cfg);
  const ids = actions.filter((x) => x.type === 'emit_reminder').map((x) => x.doseId);
  assert.deepStrictEqual(ids, [9, 3, 5]);
});

test('runner.tick applies actions in order with injected stubs', async () => {
  const doses = { 1: makeDose() };
  const events = [];
  const created = [];
  const deps = {
    cfg,
    repo: {
      getPendingOrActiveDoses: () => Object.values(doses),
      updateDose: (id, patch) => (doses[id] = { ...doses[id], ...patch }),
      getDoseById: (id) => doses[id],
    },
    bus: { emit: (name, payload) => events.push([name, payload.id]) },
    alertService: { createAlert: async (a) => { created.push(a); } },
  };
  const r = await runner.tick(at(0), deps);
  assert.strictEqual(r.actionsApplied, 2);
  assert.deepStrictEqual(events, [['dose_updated', 1], ['reminder_due', 1]]);
  assert.strictEqual(doses[1].attempts, 1);

  // A failing alert service must not break the tick.
  doses[1] = makeDose({ status: 'no_response', attempts: 2, last_reminded_at: at(5).toISOString() });
  deps.alertService.createAlert = async () => { throw new Error('boom'); };
  const r2 = await runner.tick(at(20), deps);
  assert.strictEqual(r2.actionsApplied, 1); // update_dose applied, alert failed
  assert.strictEqual(doses[1].status, 'missed');
});