import { AsyncLocalStorage } from 'node:async_hooks'
import type { DatabaseSync, StatementSync } from 'node:sqlite'
import { Pool } from 'pg'
import type { PoolClient, QueryResultRow } from 'pg'

export interface DatabaseRunResult {
  changes: number
}

export interface PreparedDatabaseQuery {
  get<T extends QueryResultRow = QueryResultRow>(...values: unknown[]): Promise<T | undefined>
  all<T extends QueryResultRow = QueryResultRow>(...values: unknown[]): Promise<T[]>
  run(...values: unknown[]): Promise<DatabaseRunResult>
}

export interface DatabaseAdapter {
  prepare(sql: string): PreparedDatabaseQuery
  exec(sql: string): void | Promise<void>
  transaction<T>(operation: () => Promise<T>): Promise<T>
  close(): void | Promise<void>
}

export class SqliteDatabaseAdapter implements DatabaseAdapter {
  constructor(private readonly database: DatabaseSync) {}

  prepare(sql: string): PreparedDatabaseQuery {
    const statement: StatementSync = this.database.prepare(sql)
    return {
      get: async <T extends QueryResultRow>(...values: unknown[]) =>
        statement.get(...values as never[]) as T | undefined,
      all: async <T extends QueryResultRow>(...values: unknown[]) =>
        statement.all(...values as never[]) as T[],
      run: async (...values: unknown[]) => ({
        changes: Number(statement.run(...values as never[]).changes),
      }),
    }
  }

  exec(sql: string) {
    this.database.exec(sql)
  }

  async transaction<T>(operation: () => Promise<T>) {
    this.database.exec('BEGIN IMMEDIATE')
    try {
      const result = await operation()
      this.database.exec('COMMIT')
      return result
    } catch (error) {
      this.database.exec('ROLLBACK')
      throw error
    }
  }

  close() {
    this.database.close()
  }
}

export function toPostgresPlaceholders(sql: string) {
  let output = ''
  let parameter = 0
  let quote: "'" | '"' | null = null
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index]
    if (quote) {
      output += character
      if (character === quote) {
        if (sql[index + 1] === quote) output += sql[++index]
        else quote = null
      }
      continue
    }
    if (character === '-' && sql[index + 1] === '-') {
      output += '--'
      index += 1
      while (index + 1 < sql.length && sql[index + 1] !== '\n') {
        output += sql[++index]
      }
    } else if (character === '/' && sql[index + 1] === '*') {
      output += '/*'
      index += 1
      let depth = 1
      while (depth > 0 && index + 1 < sql.length) {
        const next = sql[++index]
        output += next
        if (next === '/' && sql[index + 1] === '*') {
          output += sql[++index]
          depth += 1
        } else if (next === '*' && sql[index + 1] === '/') {
          output += sql[++index]
          depth -= 1
        }
      }
    } else if (character === "'" || character === '"') {
      quote = character
      output += character
    } else if (character === '?') {
      output += `$${++parameter}`
    } else {
      output += character
    }
  }
  return output
}

export class PostgresDatabaseAdapter implements DatabaseAdapter {
  private readonly currentClient = new AsyncLocalStorage<PoolClient | null>()

  constructor(private readonly pool: Pool) {}

  prepare(sql: string): PreparedDatabaseQuery {
    const query = toPostgresPlaceholders(sql)
    return {
      get: async <T extends QueryResultRow>(...values: unknown[]) => {
        const client = this.currentClient.getStore()
        const result = client
          ? await client.query<T>(query, values)
          : await this.pool.query<T>(query, values)
        return result.rows[0]
      },
      all: async <T extends QueryResultRow>(...values: unknown[]) => {
        const client = this.currentClient.getStore()
        const result = client
          ? await client.query<T>(query, values)
          : await this.pool.query<T>(query, values)
        return result.rows
      },
      run: async (...values: unknown[]) => {
        const client = this.currentClient.getStore()
        const result = client
          ? await client.query(query, values)
          : await this.pool.query(query, values)
        return { changes: result.rowCount ?? 0 }
      },
    }
  }

  async exec(sql: string) {
    const command = sql.trim().toUpperCase()
    if (command === 'BEGIN IMMEDIATE' || command === 'BEGIN' || command === 'COMMIT' || command === 'ROLLBACK') {
      throw new Error('Use DatabaseAdapter.transaction() to manage transactions.')
    }

    const client = this.currentClient.getStore()
    if (client) await client.query(sql)
    else await this.pool.query(sql)
  }

  async transaction<T>(operation: () => Promise<T>) {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      return await this.currentClient.run(client, async () => {
        try {
          const result = await operation()
          await client.query('COMMIT')
          return result
        } catch (error) {
          try {
            await client.query('ROLLBACK')
          } catch (rollbackError) {
            throw new AggregateError(
              [error, rollbackError],
              'The database transaction failed and could not be rolled back.',
            )
          }
          throw error
        }
      })
    } finally {
      client.release()
    }
  }

  async close() {
    await this.pool.end()
  }
}
