import { ARRAY_DIMS, DIMS, SCALAR_DIMS, type Dim, type Filters, type Bucket, type Summary } from '../shared/types.js'
import { query } from './db.js'
import { HttpError } from './http.js'

export const MIN_COUNT = 10

/** Only allowlisted keys with string values get through. */
export function parseFilters(input: unknown): Filters {
  if (input === undefined || input === null || input === '') return {}
  let raw = input
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw) } catch { throw new HttpError(400, 'Invalid filters') }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new HttpError(400, 'Invalid filters')
  const out: Filters = {}
  for (const [key, values] of Object.entries(raw)) {
    if (!(DIMS as readonly string[]).includes(key)) throw new HttpError(400, `Unknown filter: ${key.slice(0, 40)}`)
    if (!Array.isArray(values) || values.length > 200 || values.some(v => typeof v !== 'string' || v.length > 200))
      throw new HttpError(400, `Invalid values for ${key}`)
    if (values.length) out[key as Dim] = values as string[]
  }
  return out
}

/** `owner` limits to a partner's own lists. It cannot come from `parseFilters`; an empty list matches nothing. */
export type Scope = Filters & { owner?: string[] }
export const scopeOf = (p: { scope: Filters; sources: string[] }): Scope => ({ ...p.scope, owner: p.sources })

/** AND of every filter set (e.g. partner scope + chosen filters). Values are always parameters. */
export function where(sets: Scope[], params: unknown[] = []) {
  const parts: string[] = []
  for (const set of sets) {
    if (set.owner) {
      params.push(set.owner)
      parts.push(`s.sources && $${params.length}::text[]`)
    }
    for (const dim of DIMS) {
      const values = set[dim]
      if (!values?.length) continue
      params.push(values)
      // `dim` comes from the constant list above, never from input.
      parts.push((ARRAY_DIMS as readonly string[]).includes(dim)
        ? `s.${dim} && $${params.length}::text[]`
        : `s.${dim} = ANY($${params.length}::text[])`)
    }
  }
  return { sql: parts.length ? parts.join(' AND ') : 'TRUE', params }
}

export async function count(sets: Scope[]) {
  const w = where(sets)
  const [row] = await query(`SELECT count(*)::int AS n FROM students s WHERE ${w.sql}`, w.params)
  return row.n as number
}

/** `mask` hides counts below MIN_COUNT (partners). */
export async function summary(sets: Scope[], mask: boolean): Promise<Summary> {
  const hide = (n: number) => (mask && n > 0 && n < MIN_COUNT ? null : n)
  const breakdown = {} as Record<Dim, Bucket[]>
  // Run together: with real data volumes, one after another is slow.
  await Promise.all(DIMS.map(async dim => {
    const w = where(sets)
    const from = (SCALAR_DIMS as readonly string[]).includes(dim)
      ? `SELECT s.${dim} AS value FROM students s WHERE ${w.sql}`
      : `SELECT unnest(s.${dim}) AS value FROM students s WHERE ${w.sql}`
    const rows = await query(
      `SELECT value, count(*)::int AS n FROM (${from}) t WHERE value <> '' GROUP BY value ORDER BY n DESC, value LIMIT 200`,
      w.params)
    breakdown[dim] = rows.map(r => ({ value: r.value as string, count: hide(r.n as number) }))
  }))
  return { total: hide(await count(sets)), minCount: MIN_COUNT, breakdown }
}
