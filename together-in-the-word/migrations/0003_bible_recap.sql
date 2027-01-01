-- The group moved from the Riverside plan to The Bible Recap's chronological plan at half pace.
-- Accounts, the group, invitations and comments stay. Check marks made against the old plan belong to
-- other Scripture, so they are kept here as an archive and never counted.
ALTER TABLE completions RENAME TO riverside_completions;
DROP TABLE reading_assignments;
DROP TABLE day_videos;
DROP TABLE videos;
DROP TABLE private_notes;

ALTER TABLE reading_days DROP COLUMN volume;
ALTER TABLE reading_days DROP COLUMN ot_label;
ALTER TABLE reading_days DROP COLUMN nt_label;
ALTER TABLE reading_days ADD COLUMN episode INTEGER NOT NULL DEFAULT 0;  -- 1 to 365
ALTER TABLE reading_days ADD COLUMN part INTEGER NOT NULL DEFAULT 0;     -- 1 or 2; the recap goes with part 2
ALTER TABLE reading_days ADD COLUMN label TEXT NOT NULL DEFAULT '';
ALTER TABLE reading_days ADD COLUMN refs TEXT NOT NULL DEFAULT '[]';     -- JSON: [book, chapter, verse from?, verse to?]
ALTER TABLE reading_days ADD COLUMN minutes INTEGER NOT NULL DEFAULT 0;

CREATE TABLE day_books (day INTEGER NOT NULL REFERENCES reading_days(day), book TEXT NOT NULL, PRIMARY KEY (book, day)) WITHOUT ROWID;
CREATE TABLE day_fixes (          -- an admin's correction to one day's reading; the original stays in reading_days
  day INTEGER PRIMARY KEY REFERENCES reading_days(day),
  label TEXT NOT NULL,
  refs TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE episodes (
  episode INTEGER PRIMARY KEY CHECK (episode BETWEEN 1 AND 365),
  passage TEXT NOT NULL,
  video_id TEXT,
  video_title TEXT,
  video_source TEXT CHECK (video_source IN ('earlier', 'auto', 'admin')), -- auto = the 2027 upload, from YouTube's notice
  podcast_url TEXT,
  podcast_seconds INTEGER,
  podcast_season INTEGER,
  podcast_source TEXT NOT NULL DEFAULT 'feed' CHECK (podcast_source IN ('feed', 'admin')),
  updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE progress (           -- kind read: n is a day. kind recap: n is an episode.
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('read', 'recap')),
  n INTEGER NOT NULL,
  done_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, user_id, kind, n)
) WITHOUT ROWID;
CREATE INDEX progress_day ON progress(group_id, kind, n);
CREATE INDEX progress_user ON progress(user_id);

ALTER TABLE users ADD COLUMN version TEXT NOT NULL DEFAULT 'NIV';
ALTER TABLE users ADD COLUMN share INTEGER NOT NULL DEFAULT 0;           -- 1 = the group may see this person's progress
ALTER TABLE users ADD COLUMN remind_at TEXT;                             -- HH:MM in tz; null = off
ALTER TABLE users ADD COLUMN tz TEXT NOT NULL DEFAULT 'UTC';
ALTER TABLE users ADD COLUMN reminded_on TEXT;
ALTER TABLE users ADD COLUMN notify_replies INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN notify_news INTEGER NOT NULL DEFAULT 1;
ALTER TABLE comments ADD COLUMN kind TEXT NOT NULL DEFAULT 'thought';    -- thought, question or prayer

CREATE TABLE announcements (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX announcements_recent ON announcements(group_id, created_at);
CREATE TABLE milestones (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,              -- book:GEN or days:100
  created_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, user_id, key)
) WITHOUT ROWID;
CREATE TABLE push_devices (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX push_user ON push_devices(user_id);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
