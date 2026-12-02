import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Pool } from 'pg'
import { PostgresDatabaseAdapter, toPostgresPlaceholders } from '../src/database/database-adapter'

test('PostgreSQL placeholders ignore quoted values and SQL comments', () => {
  const query = `SELECT '?' AS literal, ? AS first, "?" AS identifier -- ?
, ? AS second /* ? /* nested ? */ ? */`

  assert.equal(
    toPostgresPlaceholders(query),
    `SELECT '?' AS literal, $1 AS first, "?" AS identifier -- ?
, $2 AS second /* ? /* nested ? */ ? */`,
  )
})

test('PostgreSQL transactions keep queries on one checked-out connection', async () => {
  const statements: Array<{ sql: string; values?: unknown[] }> = []
  const client = {
    query: async (sql: string, values?: unknown[]) => {
      statements.push({ sql, values })
      return { rows: [], rowCount: 1 }
    },
    release: () => undefined,
  }
  const pool = new Pool()
  Object.defineProperty(pool, 'connect', { value: async () => client })
  Object.defineProperty(pool, 'end', { value: async () => undefined })
  const database = new PostgresDatabaseAdapter(pool)

  const result = await database.transaction(() =>
    database.prepare('UPDATE users SET email = ? WHERE id = ?')
      .run('player@example.test', 'player-id'),
  )
  await database.close()

  assert.equal(result.changes, 1)
  assert.deepEqual(statements, [
    { sql: 'BEGIN', values: undefined },
    { sql: 'UPDATE users SET email = $1 WHERE id = $2', values: ['player@example.test', 'player-id'] },
    { sql: 'COMMIT', values: undefined },
  ])
})
