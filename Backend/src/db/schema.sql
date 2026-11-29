-- Tables are created only if they do not exist yet, so this is safe to run on every start.

CREATE TABLE IF NOT EXISTS seniors (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  language     TEXT NOT NULL,          -- e.g. hi-IN
  family_name  TEXT NOT NULL,
  family_phone TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS medicines (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  senior_id  INTEGER NOT NULL REFERENCES seniors(id),
  name       TEXT NOT NULL,
  time_hhmm  TEXT NOT NULL             -- "08:00" in Asia/Kolkata
);

CREATE TABLE IF NOT EXISTS doses (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  medicine_id       INTEGER NOT NULL REFERENCES medicines(id),
  senior_id         INTEGER NOT NULL REFERENCES seniors(id),
  date_local        TEXT NOT NULL,     -- "YYYY-MM-DD" in Asia/Kolkata
  scheduled_at      TEXT NOT NULL,     -- ISO-8601 UTC
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','taken','no_response','missed')),
  attempts          INTEGER NOT NULL DEFAULT 0,
  last_reminded_at  TEXT,
  next_reminder_at  TEXT,
  responded_at      TEXT,
  UNIQUE (medicine_id, date_local)     -- one dose per medicine per day
);

CREATE TABLE IF NOT EXISTS alerts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  dose_id     INTEGER NOT NULL REFERENCES doses(id),
  text        TEXT NOT NULL,
  severity    TEXT NOT NULL CHECK (severity IN ('info','warning','red')),
  kind        TEXT NOT NULL CHECK (kind IN ('no_response','missed','not_yet')),
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS response_log (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  dose_id          INTEGER NOT NULL REFERENCES doses(id),
  transcript       TEXT,
  language         TEXT,
  intent           TEXT,
  confidence       REAL,
  followup_needed  INTEGER NOT NULL DEFAULT 0,   -- 0/1 (repo converts to boolean)
  result           TEXT,
  created_at       TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_doses_date   ON doses(date_local);
CREATE INDEX IF NOT EXISTS idx_doses_status ON doses(status);
CREATE INDEX IF NOT EXISTS idx_alerts_dose  ON alerts(dose_id);