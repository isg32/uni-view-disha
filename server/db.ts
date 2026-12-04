import pg from 'pg'

export type Row = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
export type Query = (sql: string, params?: unknown[]) => Promise<Row[]>

let pool: pg.Pool | undefined
let override: Query | undefined

/** Tests swap in an in-process database. */
export function setQuery(q: Query) { override = q }

export const query: Query = async (sql, params = []) => {
  if (override) return override(sql, params)
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set')
  pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 })
  return (await pool.query(sql, params)).rows
}
