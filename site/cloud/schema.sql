-- Sightgeist accounts: one conversation, memory and reminders per user, shared by every device.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,            -- random id
  google_sub TEXT UNIQUE NOT NULL,
  email TEXT NOT NULL,
  name TEXT,
  sarvam_key TEXT,                -- AES-GCM encrypted with the ENC_KEY secret
  gcal TEXT,                      -- encrypted Google refresh token (calendar read-only)
  tz TEXT DEFAULT 'Asia/Kolkata',
  prefs TEXT DEFAULT '{}',        -- {"proactive":true,"quiet":["23:00","07:00"]}
  state TEXT DEFAULT '{}',        -- check-ins done today, meetings already warned about
  created INTEGER
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,         -- SHA-256 of the bearer token
  user_id TEXT NOT NULL,
  device TEXT,                    -- web / mac / windows / android
  created INTEGER, seen INTEGER
);
CREATE TABLE IF NOT EXISTS logins (  -- app sign-in: the app polls until the browser finishes
  code TEXT PRIMARY KEY, device TEXT, token TEXT, created INTEGER,
  pair TEXT, tries INTEGER DEFAULT 0  -- the code the app shows; the browser must type it (5 tries)
);
-- older databases: ALTER TABLE logins ADD COLUMN pair TEXT; ALTER TABLE logins ADD COLUMN tries INTEGER DEFAULT 0;
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,             -- user / assistant
  text TEXT NOT NULL,
  kind TEXT DEFAULT 'chat',       -- chat / nudge
  meta TEXT DEFAULT '{}',         -- nudge title, actions, which device
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_user ON messages(user_id, id);
CREATE TABLE IF NOT EXISTS facts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, text TEXT NOT NULL, ts INTEGER
);
CREATE INDEX IF NOT EXISTS facts_user ON facts(user_id);
CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, text TEXT NOT NULL,
  due INTEGER NOT NULL, done INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS reminders_due ON reminders(done, due);
CREATE TABLE IF NOT EXISTS push (
  token TEXT PRIMARY KEY, user_id TEXT NOT NULL, ts INTEGER
);
CREATE TABLE IF NOT EXISTS watches (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, title TEXT, task TEXT NOT NULL, conv TEXT NOT NULL,
  active INTEGER DEFAULT 1, pending TEXT, pending_ts INTEGER, last TEXT, last_ts INTEGER, ts INTEGER
);
CREATE INDEX IF NOT EXISTS watches_user ON watches(user_id, active);
CREATE TABLE IF NOT EXISTS jobs (  -- background jobs run on these servers instead of Sarvam Cowork
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, title TEXT, task TEXT NOT NULL,
  state TEXT NOT NULL,            -- queued / running / done / failed
  result TEXT, ts INTEGER, done_ts INTEGER
);
CREATE INDEX IF NOT EXISTS jobs_state ON jobs(state, id);
