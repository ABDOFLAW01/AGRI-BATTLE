import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Pool } from 'pg'
import { DatabaseAdapter, PostgresDatabaseAdapter, SqliteDatabaseAdapter } from './database-adapter.js'
import { POSTGRES_SCHEMA } from './postgres-schema.js'

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  readonly db: DatabaseAdapter
  readonly materialsDirectory: string
  readonly avatarsDirectory: string
  private readonly sqliteDb: DatabaseSync | null
  private readonly postgresPool: Pool | null

  constructor() {
    const databaseUrl = process.env.DATABASE_URL?.trim()
    if (databaseUrl) {
      const dataDirectory = process.env.VERCEL
        ? resolve('/tmp', 'agri-battle')
        : resolve('.data')
      mkdirSync(dataDirectory, { recursive: true })
      this.materialsDirectory = resolve(dataDirectory, 'materials')
      mkdirSync(this.materialsDirectory, { recursive: true })
      this.avatarsDirectory = resolve(dataDirectory, 'avatars')
      mkdirSync(this.avatarsDirectory, { recursive: true })
      this.postgresPool = new Pool({
        connectionString: databaseUrl,
        max: 2,
        ssl: { rejectUnauthorized: true },
      })
      this.sqliteDb = null
      this.db = new PostgresDatabaseAdapter(this.postgresPool)
      return
    }

    const databasePath = resolve(
      process.env.AGRI_BATTLE_DB ?? '.data/agri-battle.sqlite',
    )
    mkdirSync(dirname(databasePath), { recursive: true })
    this.materialsDirectory = resolve(dirname(databasePath), 'materials')
    mkdirSync(this.materialsDirectory, { recursive: true })
    this.avatarsDirectory = resolve(dirname(databasePath), 'avatars')
    mkdirSync(this.avatarsDirectory, { recursive: true })
    const sqliteDb = new DatabaseSync(databasePath)
    this.sqliteDb = sqliteDb
    this.postgresPool = null
    this.db = new SqliteDatabaseAdapter(sqliteDb)
    sqliteDb.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL COLLATE NOCASE UNIQUE,
        display_name TEXT NOT NULL COLLATE NOCASE UNIQUE,
        phone_number TEXT,
        password_hash TEXT NOT NULL,
        bio TEXT NOT NULL DEFAULT '',
        avatar_key TEXT NOT NULL DEFAULT 'leaf',
        avatar_file_name TEXT,
        avatar_data BLOB,
        role TEXT NOT NULL DEFAULT 'PLAYER'
          CHECK (role IN ('PLAYER', 'FOUNDER')),
        is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
        staff_role TEXT NOT NULL DEFAULT 'PLAYER',
        points INTEGER NOT NULL DEFAULT 0,
        target_points INTEGER NOT NULL DEFAULT 0 CHECK (target_points >= 0),
        wins INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        account_status TEXT NOT NULL DEFAULT 'ACTIVE'
          CHECK (account_status IN ('ACTIVE', 'DELETED')),
        suspended_until TEXT,
        deleted_at TEXT,
        deletion_reason TEXT,
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS sessions_expiration_idx ON sessions(expires_at);

      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS password_reset_user_idx
        ON password_reset_tokens(user_id);

      CREATE TABLE IF NOT EXISTS google_registration_tokens (
        token_hash TEXT PRIMARY KEY,
        email TEXT NOT NULL COLLATE NOCASE,
        display_name TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS system_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      ) STRICT;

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
      ) STRICT;

      CREATE TABLE IF NOT EXISTS questions (
        id TEXT PRIMARY KEY,
        exam_id TEXT REFERENCES exams(id) ON DELETE SET NULL,
        prompt TEXT NOT NULL,
        subject TEXT NOT NULL,
        difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
        choices_json TEXT NOT NULL,
        correct_index INTEGER NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS quiz_runs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_ids_json TEXT NOT NULL,
        current_index INTEGER NOT NULL DEFAULT 0,
        score INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'COMPLETED')),
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS quiz_answers (
        run_id TEXT NOT NULL REFERENCES quiz_runs(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        selected_index INTEGER NOT NULL,
        is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
        answered_at TEXT NOT NULL,
        PRIMARY KEY (run_id, question_id)
      ) STRICT;

      CREATE INDEX IF NOT EXISTS quiz_runs_user_created_idx
        ON quiz_runs(user_id, created_at);

      CREATE TABLE IF NOT EXISTS duel_queue (
        player_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        queued_at TEXT NOT NULL
      ) STRICT;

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
      ) STRICT;

      CREATE INDEX IF NOT EXISTS duel_matches_player_status_idx
        ON duel_matches(status, player_one_id, player_two_id);

      CREATE TABLE IF NOT EXISTS duel_answers (
        match_id TEXT NOT NULL REFERENCES duel_matches(id) ON DELETE CASCADE,
        player_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        selected_index INTEGER NOT NULL,
        is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
        answered_at TEXT NOT NULL,
        PRIMARY KEY (match_id, player_id, question_id)
      ) STRICT;

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        sender_id TEXT NOT NULL REFERENCES users(id),
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        attachment_data BLOB,
        attachment_type TEXT,
        attachment_name TEXT,
        attachment_kind TEXT,
        edited_at TEXT,
        deleted_at TEXT,
        deleted_by TEXT REFERENCES users(id),
        deletion_reason TEXT
      ) STRICT;

      CREATE INDEX IF NOT EXISTS chat_messages_created_idx
        ON chat_messages(created_at);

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
      ) STRICT;

      CREATE INDEX IF NOT EXISTS chat_reports_status_created_idx
        ON chat_reports(status, created_at DESC);

      CREATE TABLE IF NOT EXISTS chat_message_reactions (
        message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        emoji TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (message_id, user_id, emoji)
      ) STRICT;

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
      ) STRICT;

      CREATE INDEX IF NOT EXISTS user_moderation_actions_target_created_idx
        ON user_moderation_actions(target_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS admin_audit (
        id TEXT PRIMARY KEY,
        actor_id TEXT NOT NULL REFERENCES users(id),
        target_id TEXT REFERENCES users(id),
        action TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS admin_audit_created_idx
        ON admin_audit(created_at);

      CREATE TABLE IF NOT EXISTS admin_user_notes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id),
        author_id TEXT NOT NULL REFERENCES users(id),
        note TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS admin_user_notes_user_created_idx
        ON admin_user_notes(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS ai_interactions (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        question TEXT NOT NULL,
        response TEXT NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('local', 'ai')),
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS ai_interactions_created_idx
        ON ai_interactions(created_at DESC);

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
        file_data BLOB,
        is_published INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0, 1)),
        created_by TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS learning_materials_published_idx
        ON learning_materials(is_published, updated_at DESC);
    `)

    const userColumns = sqliteDb.prepare('PRAGMA table_info(users)')
      .all() as Array<{ name: string }>
    if (!userColumns.some((column) => column.name === 'bio')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''")
    }
    if (!userColumns.some((column) => column.name === 'phone_number')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN phone_number TEXT')
    }
    if (!userColumns.some((column) => column.name === 'avatar_key')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN avatar_key TEXT NOT NULL DEFAULT 'leaf'")
    }
    if (!userColumns.some((column) => column.name === 'avatar_file_name')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN avatar_file_name TEXT')
    }
    if (!userColumns.some((column) => column.name === 'avatar_data')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN avatar_data BLOB')
    }
    sqliteDb.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS users_phone_number_idx
      ON users(phone_number) WHERE phone_number IS NOT NULL
    `)
    if (!userColumns.some((column) => column.name === 'points')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN points INTEGER NOT NULL DEFAULT 0')
    }
    if (!userColumns.some((column) => column.name === 'target_points')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN target_points INTEGER NOT NULL DEFAULT 0')
    }
    if (!userColumns.some((column) => column.name === 'wins')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN wins INTEGER NOT NULL DEFAULT 0')
    }
    if (!userColumns.some((column) => column.name === 'losses')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN losses INTEGER NOT NULL DEFAULT 0')
    }
    if (!userColumns.some((column) => column.name === 'account_status')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'ACTIVE'")
    }
    if (!userColumns.some((column) => column.name === 'suspended_until')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN suspended_until TEXT')
    }
    if (!userColumns.some((column) => column.name === 'deleted_at')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN deleted_at TEXT')
    }
    if (!userColumns.some((column) => column.name === 'deletion_reason')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN deletion_reason TEXT')
    }
    if (!userColumns.some((column) => column.name === 'is_admin')) {
      sqliteDb.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1))')
    }
    if (!userColumns.some((column) => column.name === 'staff_role')) {
      sqliteDb.exec("ALTER TABLE users ADD COLUMN staff_role TEXT NOT NULL DEFAULT 'PLAYER'")
    }
    sqliteDb.exec(`
      UPDATE users
      SET staff_role = CASE
        WHEN role = 'FOUNDER' THEN 'FOUNDER'
        WHEN is_admin = 1 THEN 'ADMIN_ASSISTANT'
        ELSE 'PLAYER'
      END
      WHERE staff_role = 'PLAYER'
    `)

    const questionColumns = sqliteDb.prepare('PRAGMA table_info(questions)')
      .all() as Array<{ name: string }>
    if (!questionColumns.some((column) => column.name === 'exam_id')) {
      sqliteDb.exec('ALTER TABLE questions ADD COLUMN exam_id TEXT REFERENCES exams(id) ON DELETE SET NULL')
    }

    const sessionColumns = sqliteDb.prepare('PRAGMA table_info(sessions)')
      .all() as Array<{ name: string }>
    if (!sessionColumns.some((column) => column.name === 'last_seen_at')) {
      sqliteDb.exec("ALTER TABLE sessions ADD COLUMN last_seen_at TEXT NOT NULL DEFAULT ''")
    }
    const materialColumns = sqliteDb.prepare('PRAGMA table_info(learning_materials)')
      .all() as Array<{ name: string }>
    if (!materialColumns.some((column) => column.name === 'file_data')) {
      sqliteDb.exec('ALTER TABLE learning_materials ADD COLUMN file_data BLOB')
    }
    const chatColumns = sqliteDb.prepare('PRAGMA table_info(chat_messages)')
      .all() as Array<{ name: string }>
    if (!chatColumns.some((column) => column.name === 'attachment_data')) {
      sqliteDb.exec('ALTER TABLE chat_messages ADD COLUMN attachment_data BLOB')
    }
    if (!chatColumns.some((column) => column.name === 'attachment_type')) {
      sqliteDb.exec('ALTER TABLE chat_messages ADD COLUMN attachment_type TEXT')
    }
    if (!chatColumns.some((column) => column.name === 'attachment_name')) {
      sqliteDb.exec('ALTER TABLE chat_messages ADD COLUMN attachment_name TEXT')
    }
    if (!chatColumns.some((column) => column.name === 'attachment_kind')) {
      sqliteDb.exec('ALTER TABLE chat_messages ADD COLUMN attachment_kind TEXT')
    }
    if (!chatColumns.some((column) => column.name === 'edited_at')) {
      sqliteDb.exec('ALTER TABLE chat_messages ADD COLUMN edited_at TEXT')
    }
    sqliteDb.exec(`
      CREATE INDEX IF NOT EXISTS sessions_presence_idx
      ON sessions(user_id, expires_at, last_seen_at)
    `)
    this.purgeLegacyPermanentlyDeletedUsers()
  }

  private purgeLegacyPermanentlyDeletedUsers() {
    const legacyUser = this.sqliteDb!.prepare(`
      SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid' LIMIT 1
    `).get()
    if (!legacyUser) return

    const founder = this.sqliteDb!.prepare(
      "SELECT value FROM system_settings WHERE key = 'founder_user_id'",
    ).get() as { value: string } | undefined

    this.sqliteDb!.exec('BEGIN IMMEDIATE')
    try {
      this.sqliteDb!.prepare(`
        DELETE FROM duel_matches
        WHERE player_one_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
          OR player_two_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      this.sqliteDb!.prepare(`
        UPDATE duel_matches SET winner_id = NULL
        WHERE winner_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      this.sqliteDb!.prepare(`
        DELETE FROM duel_answers
        WHERE player_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      this.sqliteDb!.prepare(`
        DELETE FROM duel_queue
        WHERE player_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      this.sqliteDb!.prepare(`
        DELETE FROM quiz_runs
        WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      this.sqliteDb!.prepare(`
        DELETE FROM admin_user_notes
        WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
          OR author_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      this.sqliteDb!.prepare(`
        UPDATE chat_reports SET reviewed_by = NULL
        WHERE reviewed_by IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      this.sqliteDb!.prepare(`
        DELETE FROM user_moderation_actions
        WHERE actor_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
          OR target_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      this.sqliteDb!.prepare(`
        DELETE FROM chat_messages
        WHERE sender_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      this.sqliteDb!.prepare(`
        UPDATE chat_messages SET deleted_by = NULL
        WHERE deleted_by IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      this.sqliteDb!.prepare(`
        DELETE FROM admin_audit
        WHERE actor_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      this.sqliteDb!.prepare(`
        UPDATE admin_audit SET target_id = NULL
        WHERE target_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      this.sqliteDb!.prepare(`
        DELETE FROM ai_interactions
        WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      this.sqliteDb!.prepare(`
        DELETE FROM google_registration_tokens
        WHERE email IN (SELECT email FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
      `).run()
      if (founder) {
        this.sqliteDb!.prepare(`
          UPDATE exams SET created_by = ?
          WHERE created_by IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
        `).run(founder.value)
        this.sqliteDb!.prepare(`
          UPDATE learning_materials SET created_by = ?
          WHERE created_by IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
        `).run(founder.value)
      } else {
        this.sqliteDb!.prepare(`
          DELETE FROM learning_materials
          WHERE created_by IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
        `).run()
        this.sqliteDb!.prepare(`
          DELETE FROM exams
          WHERE created_by IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.invalid')
        `).run()
      }
      this.sqliteDb!.prepare(`
        DELETE FROM users WHERE email LIKE 'deleted-%@deleted.invalid'
      `).run()
      this.sqliteDb!.exec('COMMIT')
    } catch (error) {
      this.sqliteDb!.exec('ROLLBACK')
      throw error
    }
  }

  async onModuleInit() {
    if (this.postgresPool) await this.postgresPool.query(POSTGRES_SCHEMA)
  }

  async onModuleDestroy() {
    await this.db.close()
  }
}
