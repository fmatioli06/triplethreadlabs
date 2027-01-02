-- token_hash is the SHA-256 (hex) of the secret in each person's private link.
-- The secret itself is never stored here or in the repo.
CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  ink TEXT NOT NULL,            -- readable text color on top of `color`
  token_hash TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS holds (
  id TEXT PRIMARY KEY,          -- made on the phone, so a resend can't double count
  person_id INTEGER NOT NULL REFERENCES people(id),
  day TEXT NOT NULL,            -- YYYY-MM-DD, Eastern time
  seconds INTEGER NOT NULL,
  saved_at INTEGER NOT NULL,    -- ms, when the phone saved it
  by_hand INTEGER NOT NULL DEFAULT 0 -- 1 when typed in, 0 when timed
);
CREATE INDEX IF NOT EXISTS holds_person_day ON holds (person_id, day);
