export const POSTGRES_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  phone_number TEXT,
  password_hash TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_key TEXT NOT NULL DEFAULT 'leaf',
  avatar_file_name TEXT,
  avatar_data BYTEA,
  role TEXT NOT NULL DEFAULT 'PLAYER' CHECK (role IN ('PLAYER', 'FOUNDER')),
  is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  staff_role TEXT NOT NULL DEFAULT 'PLAYER',
  points INTEGER NOT NULL DEFAULT 0,
  target_points INTEGER NOT NULL DEFAULT 0 CHECK (target_points >= 0),
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  account_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (account_status IN ('ACTIVE', 'DELETED')),
  suspended_until TEXT,
  deleted_at TEXT,
  deletion_reason TEXT,
  created_at TEXT NOT NULL
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS staff_role TEXT NOT NULL DEFAULT 'PLAYER';
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_until TEXT;
UPDATE users
SET staff_role = CASE WHEN role = 'FOUNDER' THEN 'FOUNDER' WHEN is_admin THEN 'ADMIN_ASSISTANT' ELSE 'PLAYER' END
WHERE staff_role = 'PLAYER';
CREATE UNIQUE INDEX IF NOT EXISTS users_email_nocase_idx ON users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS users_display_name_nocase_idx ON users (lower(display_name));
CREATE UNIQUE INDEX IF NOT EXISTS users_phone_number_idx ON users (phone_number) WHERE phone_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expiration_idx ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS sessions_presence_idx ON sessions(user_id, expires_at, last_seen_at);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS password_reset_user_idx ON password_reset_tokens(user_id);

CREATE TABLE IF NOT EXISTS google_registration_tokens (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS system_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS exams (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  time_limit_seconds INTEGER NOT NULL DEFAULT 1800 CHECK (time_limit_seconds BETWEEN 60 AND 14400),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  exam_id TEXT REFERENCES exams(id) ON DELETE SET NULL,
  prompt TEXT NOT NULL,
  subject TEXT NOT NULL,
  difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
  choices_json TEXT NOT NULL,
  correct_index INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS quiz_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_ids_json TEXT NOT NULL,
  current_index INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'COMPLETED')),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS quiz_answers (
  run_id TEXT NOT NULL REFERENCES quiz_runs(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  selected_index INTEGER NOT NULL,
  is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
  answered_at TEXT NOT NULL,
  PRIMARY KEY (run_id, question_id)
);
CREATE INDEX IF NOT EXISTS quiz_runs_user_created_idx ON quiz_runs(user_id, created_at);

CREATE TABLE IF NOT EXISTS duel_queue (
  player_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  queued_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS duel_matches (
  id TEXT PRIMARY KEY,
  player_one_id TEXT NOT NULL REFERENCES users(id),
  player_two_id TEXT NOT NULL REFERENCES users(id),
  question_ids_json TEXT NOT NULL,
  current_index INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'COMPLETED')),
  winner_id TEXT REFERENCES users(id),
  points_awarded INTEGER NOT NULL DEFAULT 0 CHECK (points_awarded IN (0, 1)),
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS duel_matches_player_status_idx ON duel_matches(status, player_one_id, player_two_id);
CREATE TABLE IF NOT EXISTS duel_answers (
  match_id TEXT NOT NULL REFERENCES duel_matches(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  selected_index INTEGER NOT NULL,
  is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
  answered_at TEXT NOT NULL,
  PRIMARY KEY (match_id, player_id, question_id)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL REFERENCES users(id),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  attachment_data BYTEA,
  attachment_type TEXT,
  attachment_name TEXT,
  attachment_kind TEXT,
  edited_at TEXT,
  deleted_at TEXT,
  deleted_by TEXT REFERENCES users(id),
  deletion_reason TEXT
);
CREATE INDEX IF NOT EXISTS chat_messages_created_idx ON chat_messages(created_at);
CREATE TABLE IF NOT EXISTS chat_reports (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED', 'DISMISSED')),
  created_at TEXT NOT NULL,
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  UNIQUE (message_id, reporter_id)
);
CREATE INDEX IF NOT EXISTS chat_reports_status_created_idx ON chat_reports(status, created_at DESC);
CREATE TABLE IF NOT EXISTS chat_message_reactions (
  message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);
CREATE INDEX IF NOT EXISTS chat_message_reactions_message_idx
  ON chat_message_reactions(message_id);
CREATE TABLE IF NOT EXISTS user_moderation_actions (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES users(id),
  target_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL CHECK (action IN ('WARNING', 'SUSPENSION', 'SUSPENSION_LIFTED')),
  reason TEXT NOT NULL,
  expires_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS user_moderation_actions_target_created_idx
  ON user_moderation_actions(target_id, created_at DESC);
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_data BYTEA;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_type TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_name TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_kind TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS edited_at TEXT;
CREATE TABLE IF NOT EXISTS admin_audit (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES users(id),
  target_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_audit_created_idx ON admin_audit(created_at);
CREATE TABLE IF NOT EXISTS admin_user_notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  author_id TEXT NOT NULL REFERENCES users(id),
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_user_notes_user_created_idx ON admin_user_notes(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS ai_interactions (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  question TEXT NOT NULL,
  response TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('local', 'ai')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_interactions_created_idx ON ai_interactions(created_at DESC);
CREATE TABLE IF NOT EXISTS learning_materials (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('book', 'lesson', 'explanation', 'image', 'video')),
  description TEXT NOT NULL DEFAULT '',
  external_url TEXT NOT NULL DEFAULT '',
  file_name TEXT,
  file_mime TEXT,
  file_size INTEGER,
  file_data BYTEA,
  is_published INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0, 1)),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS learning_materials_published_idx ON learning_materials(is_published, updated_at DESC);

ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_data BYTEA;
ALTER TABLE learning_materials ADD COLUMN IF NOT EXISTS file_data BYTEA;
`
