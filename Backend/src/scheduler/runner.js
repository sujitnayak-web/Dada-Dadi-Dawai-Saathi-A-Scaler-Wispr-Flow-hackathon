'use strict';

/**
 * Scheduler runner: runs the pure state machine on a timer and applies the
 * resulting actions through repo / bus / alertService.
 * Real dependencies are required lazily so tests can inject stubs and run
 * without a database or other parts present.
 */

const { evaluateDoses } = require('./stateMachine');

let timer = null;
let running = false; // prevents overlapping ticks

/** Resolve dependencies, using injected ones first and real modules otherwise. */
function resolveDeps(deps = {}) {
  return {
    repo: deps.repo || require('../db/repo'),
    bus: deps.bus || require('../events/bus'),
    alertService: deps.alertService || require('../services/alertService'),
    cfg: deps.cfg || require('../config').cfg,
  };
}

/**
 * One scheduler pass.
 * @param {Date} now
 * @param {{repo?:object, bus?:object, alertService?:object, cfg?:object}} deps optional, for tests
 * @returns {Promise<{actionsApplied:number}>}
 */
async function tick(now = new Date(), deps = {}) {
  if (running) return { actionsApplied: 0 };
  running = true;
  let actionsApplied = 0;

  try {
    const { repo, bus, alertService, cfg } = resolveDeps(deps);
    const doses = repo.getPendingOrActiveDoses();
    const { actions } = evaluateDoses(now, doses, cfg);

    for (const action of actions) {
      try {
        if (action.type === 'update_dose') {
          const updated = repo.updateDose(action.doseId, action.patch);
          bus.emit('dose_updated', updated);
        } else if (action.type === 'emit_reminder') {
          const fresh = repo.getDoseById(action.doseId); // reflects the update above
          if (fresh) bus.emit('reminder_due', fresh);
        } else if (action.type === 'create_alert') {
          await alertService.createAlert({
            doseId: action.doseId,
            kind: action.kind,
            severity: action.severity,
            now,
          });
        } else {
          continue; // unknown action: ignore
        }
        actionsApplied += 1;
      } catch (err) {
        // One failing action must never stop the rest of the tick.
        console.error(`[runner] action failed (${action.type}, dose ${action.doseId}):`, err.message);
      }
    }
  } catch (err) {
    console.error('[runner] tick failed:', err.message);
  } finally {
    running = false;
  }

  return { actionsApplied };
}

/** Start the interval loop and run one tick immediately. */
function start() {
  if (timer) return;
  const { tickMs } = require('../config');
  tick(new Date()).catch((e) => console.error('[runner] first tick error:', e.message));
  timer = setInterval(() => {
    tick(new Date()).catch((e) => console.error('[runner] tick error:', e.message));
  }, tickMs);
  timer.unref(); // do not keep the process (or tests) alive
}

/** Stop the interval loop. */
function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { start, tick, stop };