import pg from 'pg'
import { env } from './env'

// bigint -> number (counts stay far below 2^53).
pg.types.setTypeParser(20, (v) => Number(v))

type G = typeof globalThis & { __porticoPool?: pg.Pool }
const g = globalThis as G

function pool(): pg.Pool {
  g.__porticoPool ??= new pg.Pool({ connectionString: env().DATABASE_URL, max: 10, idleTimeoutMillis: 20_000 })
  return g.__porticoPool
}

export interface Tx {
  query<R extends pg.QueryResultRow = any>(text: string, params?: unknown[]): Promise<pg.QueryResult<R>>
  rows<R extends pg.QueryResultRow = any>(text: string, params?: unknown[]): Promise<R[]>
  one<R extends pg.QueryResultRow = any>(text: string, params?: unknown[]): Promise<R | undefined>
}

export interface TxOptions {
  serializable?: boolean
  readOnly?: boolean
  statementTimeoutMs?: number
}

/** The only way to touch the database. Opens a transaction, runs fn, commits or rolls back. */
export async function tx<T>(fn: (tx: Tx) => Promise<T>, opts: TxOptions = {}): Promise<T> {
  const attempts = opts.serializable ? 4 : 1
  for (let attempt = 1; ; attempt++) {
    const client = await pool().connect()
    try {
      await client.query(`BEGIN ISOLATION LEVEL ${opts.serializable ? 'SERIALIZABLE' : 'READ COMMITTED'}${opts.readOnly ? ' READ ONLY' : ''}`)
      await client.query(`SET LOCAL statement_timeout = ${Math.floor(opts.statementTimeoutMs ?? 8000)}`)
      const t: Tx = {
        query: (text, params) => client.query(text, params as any[]),
        rows: async (text, params) => (await client.query(text, params as any[])).rows,
        one: async (text, params) => (await client.query(text, params as any[])).rows[0],
      }
      const out = await fn(t)
      await client.query('COMMIT')
      return out
    } catch (e: any) {
      await client.query('ROLLBACK').catch(() => {})
      if (opts.serializable && e?.code === '40001' && attempt < attempts) continue
      throw e
    } finally {
      client.release()
    }
  }
}

export const read = <T>(fn: (t: Tx) => Promise<T>) => tx(fn, { readOnly: true })

export async function closePool() {
  await g.__porticoPool?.end()
  g.__porticoPool = undefined
}

export const isUniqueViolation = (e: any, constraint?: string) => e?.code === '23505' && (!constraint || e?.constraint === constraint)

/** Escape LIKE metacharacters for ILIKE searches. */
export const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`)
