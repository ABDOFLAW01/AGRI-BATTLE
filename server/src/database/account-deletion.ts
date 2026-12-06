import type { DatabaseAdapter } from './database-adapter.js'

export async function eraseAccountData(
  database: DatabaseAdapter,
  userId: string,
  contentOwnerId: string | null,
) {
  await database.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId)
  await database.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(userId)
  await database.prepare('DELETE FROM admin_user_notes WHERE user_id = ? OR author_id = ?')
    .run(userId, userId)
  await database.prepare('UPDATE chat_reports SET reviewed_by = NULL WHERE reviewed_by = ?').run(userId)
  await database.prepare('DELETE FROM user_moderation_actions WHERE actor_id = ? OR target_id = ?')
    .run(userId, userId)
  await database.prepare('DELETE FROM quiz_runs WHERE user_id = ?').run(userId)
  await database.prepare('DELETE FROM duel_matches WHERE player_one_id = ? OR player_two_id = ?')
    .run(userId, userId)
  await database.prepare('UPDATE duel_matches SET winner_id = NULL WHERE winner_id = ?').run(userId)
  await database.prepare('DELETE FROM duel_answers WHERE player_id = ?').run(userId)
  await database.prepare('DELETE FROM duel_queue WHERE player_id = ?').run(userId)
  await database.prepare('DELETE FROM chat_messages WHERE sender_id = ?').run(userId)
  await database.prepare('UPDATE chat_messages SET deleted_by = NULL WHERE deleted_by = ?').run(userId)
  await database.prepare('DELETE FROM ai_interactions WHERE user_id = ?').run(userId)
  await database.prepare(`
    DELETE FROM google_registration_tokens
    WHERE email = (SELECT email FROM users WHERE id = ?)
  `).run(userId)

  if (contentOwnerId) {
    await database.prepare('UPDATE exams SET created_by = ? WHERE created_by = ?')
      .run(contentOwnerId, userId)
    await database.prepare('UPDATE learning_materials SET created_by = ? WHERE created_by = ?')
      .run(contentOwnerId, userId)
  } else {
    await database.prepare('DELETE FROM learning_materials WHERE created_by = ?').run(userId)
    await database.prepare('DELETE FROM exams WHERE created_by = ?').run(userId)
  }

  return database.prepare('DELETE FROM users WHERE id = ?').run(userId)
}
