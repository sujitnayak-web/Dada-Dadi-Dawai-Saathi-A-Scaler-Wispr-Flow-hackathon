// ALL SQL IN THE PROJECT LIVES HERE (plus schema.sql).
// Parts B and C only call the functions exported at the bottom.
const { getDb } = require('./index');
const { DEMO_MODE } = require('../config');

// ---------- Time helpers (India has no daylight saving: always UTC+5:30) ----------
const IST_OFFSET_MS = 330 * 60 * 1000;

// Date -> "YYYY-MM-DD" as seen in Asia/Kolkata
function istDateString(date) {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

// ("2025-01-31", "08:00") in IST -> ISO UTC string
function istTimeToUtcIso(dateLocal, hhmm) {
  const [y, m, d] = dateLocal.split('-').map(Number);
  const [h, min] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, h, min) - IST_OFFSET_MS).toISOString();
}

// ---------- Shared query: a dose joined with its medicine ----------
const DOSE_SELECT = `
  SELECT d.id, d.medicine_id, d.senior_id, m.name AS medicine_name, m.time_hhmm,
         d.date_local, d.scheduled_at, d.status, d.attempts,
         d.last_reminded_at, d.next_reminder_at, d.responded_at
  FROM doses d
  JOIN medicines m ON m.id = d.medicine_id
`;

// Columns that updateDose() is allowed to change (protects against bad keys)
const UPDATABLE_DOSE_COLUMNS = [
  'status', 'attempts', 'scheduled_at',
  'last_reminded_at', 'next_reminder_at', 'responded_at',
];

// ---------- Doses ----------

// Make sure today's doses exist (handles the server running past midnight IST).
function ensureTodayDoses(now = new Date()) {
  const date = istDateString(now);
  const { n } = getDb().prepare('SELECT COUNT(*) AS n FROM doses WHERE date_local = ?').get(date);
  if (n === 0) createTodayDoses(now, { demo: false });
}

// Create one pending dose per medicine for today (IST).
// demo=true -> due at now+5s, +30s, +60s (display time_hhmm stays 08:00/13:00/21:00).
function createTodayDoses(now = new Date(), { demo = false } = {}) {
  const db = getDb();
  const date = istDateString(now);
  const medicines = db.prepare('SELECT * FROM medicines ORDER BY time_hhmm').all();
  const demoOffsetsMs = [5000, 30000, 60000];

  const insert = db.prepare(`
    INSERT OR IGNORE INTO doses (medicine_id, senior_id, date_local, scheduled_at, status, attempts)
    VALUES (?, ?, ?, ?, 'pending', 0)
  `);

  const run = db.transaction(() => {
    medicines.forEach((med, i) => {
      let scheduledAt;
      if (demo) {
        // If there are more than 3 medicines, keep spacing them 30s apart
        const offset = demoOffsetsMs[i] !== undefined ? demoOffsetsMs[i] : 60000 + (i - 2) * 30000;
        scheduledAt = new Date(now.getTime() + offset).toISOString();
      } else {
        scheduledAt = istTimeToUtcIso(date, med.time_hhmm);
      }
      insert.run(med.id, med.senior_id, date, scheduledAt);
    });
  });
  run();
}

// All of today's doses (by IST date of nowIso), earliest first.
function getTodayDoses(nowIso) {
  const now = new Date(nowIso);
  ensureTodayDoses(now);
  const date = istDateString(now);
  return getDb()
    .prepare(`${DOSE_SELECT} WHERE d.date_local = ? ORDER BY d.scheduled_at`)
    .all(date);
}

function getDoseById(id) {
  return getDb().prepare(`${DOSE_SELECT} WHERE d.id = ?`).get(id) || null;
}

// Today's doses that still need attention (status pending or no_response).
function getPendingOrActiveDoses() {
  const now = new Date();
  ensureTodayDoses(now);
  return getDb()
    .prepare(`${DOSE_SELECT} WHERE d.date_local = ? AND d.status IN ('pending','no_response')
              ORDER BY d.scheduled_at`)
    .all(istDateString(now));
}

// Change some columns of a dose. patch uses doses column names only.
function updateDose(id, patch) {
  const keys = Object.keys(patch || {}).filter((k) => patch[k] !== undefined);
  for (const k of keys) {
    if (!UPDATABLE_DOSE_COLUMNS.includes(k)) {
      throw new Error(`updateDose: column "${k}" is not allowed`);
    }
  }
  if (keys.length > 0) {
    const setClause = keys.map((k) => `${k} = ?`).join(', ');
    const values = keys.map((k) => patch[k]);
    const result = getDb().prepare(`UPDATE doses SET ${setClause} WHERE id = ?`).run(...values, id);
    if (result.changes === 0) throw new Error(`updateDose: dose ${id} not found`);
  }
  const dose = getDoseById(id);
  if (!dose) throw new Error(`updateDose: dose ${id} not found`);
  return dose;
}

// ---------- Alerts ----------

function insertAlert({ doseId, text, severity, kind, createdAt }) {
  const created_at = createdAt || new Date().toISOString();
  const info = getDb()
    .prepare('INSERT INTO alerts (dose_id, text, severity, kind, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(doseId, text, severity, kind, created_at);
  return { id: Number(info.lastInsertRowid), dose_id: doseId, text, severity, kind, created_at };
}

// Newest first
function listAlerts() {
  return getDb().prepare('SELECT * FROM alerts ORDER BY created_at DESC, id DESC').all();
}

// ---------- Response log ----------

// Accepts camelCase (doseId, followupNeeded, createdAt) or snake_case keys.
function insertResponseLog(row) {
  const followup = row.followup_needed !== undefined ? row.followup_needed : row.followupNeeded;
  getDb()
    .prepare(`INSERT INTO response_log
      (dose_id, transcript, language, intent, confidence, followup_needed, result, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(
      row.dose_id !== undefined ? row.dose_id : row.doseId,
      row.transcript ?? null,
      row.language ?? null,
      row.intent ?? null,
      row.confidence ?? null,
      followup ? 1 : 0,                       // boolean -> 0/1 for SQLite
      row.result ?? null,
      row.created_at || row.createdAt || new Date().toISOString()
    );
}

// Extra helper: read the log back, converting followup_needed to a real boolean.
function listResponseLog(doseId) {
  const rows = doseId
    ? getDb().prepare('SELECT * FROM response_log WHERE dose_id = ? ORDER BY id').all(doseId)
    : getDb().prepare('SELECT * FROM response_log ORDER BY id').all();
  return rows.map((r) => ({ ...r, followup_needed: Boolean(r.followup_needed) }));
}

// ---------- Senior / seeding / reset ----------

function getSenior() {
  return getDb().prepare('SELECT * FROM seniors ORDER BY id LIMIT 1').get() || null;
}

function isEmpty() {
  return getDb().prepare('SELECT COUNT(*) AS n FROM seniors').get().n === 0;
}

// Used by seed.js: insert one senior and their medicines.
function insertSeedData(senior, medicines) {
  const db = getDb();
  db.transaction(() => {
    const info = db
      .prepare('INSERT INTO seniors (name, language, family_name, family_phone) VALUES (?, ?, ?, ?)')
      .run(senior.name, senior.language, senior.family_name, senior.family_phone);
    const seniorId = Number(info.lastInsertRowid);
    const insMed = db.prepare('INSERT INTO medicines (senior_id, name, time_hhmm) VALUES (?, ?, ?)');
    for (const m of medicines) insMed.run(seniorId, m.name, m.time_hhmm);
  })();
}

// Wipe doses, alerts and response_log, then create today's doses fresh (all pending, attempts 0).
// In DEMO_MODE the doses are due at now+5s / +30s / +60s so a demo works at any hour.
function resetDemoData() {
  const db = getDb();
  db.transaction(() => {
    // children first because of foreign keys
    db.prepare('DELETE FROM response_log').run();
    db.prepare('DELETE FROM alerts').run();
    db.prepare('DELETE FROM doses').run();
  })();
  createTodayDoses(new Date(), { demo: DEMO_MODE });
}

module.exports = {
  // contract functions
  getTodayDoses,
  getDoseById,
  getPendingOrActiveDoses,
  updateDose,
  insertAlert,
  listAlerts,
  insertResponseLog,
  getSenior,
  resetDemoData,
  // extras (Part A internal use / handy helpers)
  listResponseLog,
  isEmpty,
  insertSeedData,
  createTodayDoses,
  ensureTodayDoses,
  istDateString,
};