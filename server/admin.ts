import { createHash, randomBytes } from 'node:crypto'
import { clerk, requireAdmin } from './auth.js'
import { log } from './audit.js'
import { query } from './db.js'
import { parseFilters, scopeOf, summary, where } from './filters.js'
import { HttpError, body, handle, int, json, str } from './http.js'
import { ARRAY_DIMS, SCALAR_DIMS, STATUSES, TRANSITIONS, type Status } from '../shared/types.js'

const emailOk = (v: unknown) => {
  if (v === '' || v === undefined) return '' // can be added later; requests need it
  const e = str(v, 'authorized email').toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new HttpError(400, 'Invalid authorized email')
  return e
}
const expiry = (v: unknown) => {
  if (!v) return null
  const d = new Date(String(v))
  if (Number.isNaN(d.getTime())) throw new HttpError(400, 'Invalid expiry date')
  return d.toISOString()
}
const text = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 500)
const list = (v: unknown) => [...new Set(String(v ?? '').split(/[,;]/).map(text).filter(Boolean))]

const lists = (v: unknown) => [...new Set((Array.isArray(v) ? v.join(',') : String(v ?? '')).split(',').map(x => text(x).toLowerCase()).filter(Boolean))]

function toStudent(row: Record<string, unknown>) {
  const s: Record<string, unknown> = {
    name: text(row.name), phone: text(row.phone), email: text(row.email).toLowerCase(), address: text(row.address),
    extra: row.extra && typeof row.extra === 'object' ? row.extra : {},
  }
  for (const d of SCALAR_DIMS) s[d] = text(row[d])
  for (const d of ARRAY_DIMS) s[d] = list(row[d])
  s.sources = lists(row.sources)
  // Name is part of every key: siblings and school contacts share phone numbers and emails.
  const name = String(s.name).toLowerCase()
  const contact = String(s.phone).replace(/\D/g, '').slice(-10) || (s.email as string)
  if (!contact && !name) return null
  const identity = contact ? `${contact}|${name}` : [name, s.city, s.class].join('|').toLowerCase()
  s.dedup_key = createHash('sha256').update(identity).digest('hex')
  s.ref_code = 'DS-' + randomBytes(6).toString('hex').toUpperCase()
  return s
}

export async function importStudents(rows: unknown) {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) throw new HttpError(400, 'Send 1 to 1000 rows per batch')
  const unique = new Map<unknown, Record<string, unknown>>()
  for (const r of rows) {
    const s = r && typeof r === 'object' ? toStudent(r as Record<string, unknown>) : null
    if (s) unique.set(s.dedup_key, s)
  }
  const cols = ['name', 'phone', 'email', 'address', ...SCALAR_DIMS, ...ARRAY_DIMS, 'sources', 'extra']
  const select = cols.map(c => c === 'sources' || (ARRAY_DIMS as readonly string[]).includes(c)
    ? `ARRAY(SELECT jsonb_array_elements_text(r->'${c}'))`
    : c === 'extra' ? `r->'extra'` : `r->>'${c}'`)
  if (unique.size) {
    // ref_code is kept on update, so a student's code is stable.
    await query(
      `INSERT INTO students (ref_code, dedup_key, ${cols.join(', ')})
       SELECT r->>'ref_code', r->>'dedup_key', ${select.join(', ')} FROM jsonb_array_elements($1::jsonb) AS r
       ON CONFLICT (dedup_key) DO UPDATE SET ${cols.map(c => c === 'sources'
         // A student on two lists stays on both.
         ? 'sources = ARRAY(SELECT DISTINCT unnest(students.sources || EXCLUDED.sources))'
         : `${c} = EXCLUDED.${c}`).join(', ')}`,
      [JSON.stringify([...unique.values()])])
  }
  return { imported: unique.size, skipped: rows.length - unique.size }
}

export default handle(async (req, url) => {
  const me = await requireAdmin(req)
  const action = url.searchParams.get('action')

  if (req.method === 'GET') {
    if (action === 'summary') return json(await summary([parseFilters(url.searchParams.get('filters'))], false))
    if (action === 'partners') return json(await query('SELECT * FROM partners ORDER BY id DESC'))
    if (action === 'requests') {
      return json(await query(
        `SELECT r.*, p.partner_code, p.organisation FROM data_requests r JOIN partners p ON p.id = r.partner_id ORDER BY r.id DESC`))
    }
    if (action === 'activity') {
      return json(await query(
        `SELECT a.*, p.partner_code FROM activity_logs a LEFT JOIN partners p ON p.id = a.partner_id ORDER BY a.id DESC LIMIT 300`))
    }
  }

  if (req.method !== 'POST') throw new HttpError(404, 'Unknown action')
  const b = await body(req)

  if (action === 'import') {
    const result = await importStudents(b.rows)
    await log(me.username, null, 'import', result)
    return json(result)
  }

  if (action === 'createPartner') {
    const code = str(b.partner_code, 'partner ID', 40).toUpperCase()
    const username = str(b.username, 'username', 60).toLowerCase()
    const password = str(b.password, 'password')
    const email = emailOk(b.authorized_email)
    const scope = parseFilters(b.scope)
    const expiresAt = expiry(b.expires_at)
    if ((await query('SELECT 1 FROM partners WHERE partner_code = $1', [code])).length)
      throw new HttpError(409, 'Partner ID already in use')
    // An existing login (from the old dashboard) can be linked instead of created.
    const found = await clerk().users.getUserList({ username: [username] })
    let user = found.data[0]
    if (user?.publicMetadata.role === 'admin') throw new HttpError(409, 'That username belongs to an admin')
    if (!user) {
      try {
        user = await clerk().users.createUser({ username, password, publicMetadata: { role: 'user' } })
      } catch (err) {
        const detail = (err as { errors?: { longMessage?: string }[] }).errors?.[0]?.longMessage
        throw new HttpError(400, detail ?? 'Could not create the login')
      }
    }
    const [partner] = await query(
      `INSERT INTO partners (partner_code, clerk_user_id, username, organisation, authorized_email, scope, expires_at, sources)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (clerk_user_id) DO NOTHING RETURNING *`,
      [code, user.id, username, text(b.organisation), email, JSON.stringify(scope), expiresAt, lists(b.sources)])
    if (!partner) throw new HttpError(409, 'That login already has a partner account')
    await log(me.username, partner.id, 'create_partner', { code })
    return json({ ...partner, linkedExisting: !!found.data[0] }, 201)
  }

  if (action === 'updatePartner') {
    const id = int(b.id, 'id')
    const [partner] = await query('SELECT * FROM partners WHERE id = $1', [id])
    if (!partner) throw new HttpError(404, 'Partner not found')
    const status = (b.status ?? partner.status) as Status
    if (!STATUSES.includes(status)) throw new HttpError(400, 'Invalid status')
    if (status !== partner.status && !TRANSITIONS[partner.status as Status].includes(status))
      throw new HttpError(409, `Cannot move from ${partner.status} to ${status}`)
    const next = {
      organisation: b.organisation === undefined ? partner.organisation : text(b.organisation),
      authorized_email: b.authorized_email === undefined ? partner.authorized_email : emailOk(b.authorized_email),
      scope: b.scope === undefined ? partner.scope : parseFilters(b.scope),
      expires_at: b.expires_at === undefined ? partner.expires_at : expiry(b.expires_at),
      sources: b.sources === undefined ? partner.sources : lists(b.sources),
    }
    const [updated] = await query(
      `UPDATE partners SET status=$2, organisation=$3, authorized_email=$4, scope=$5, expires_at=$6, sources=$7 WHERE id=$1 RETURNING *`,
      [id, status, next.organisation, next.authorized_email, JSON.stringify(next.scope), next.expires_at, next.sources])
    await log(me.username, id, 'update_partner', { from: partner.status, to: status, ...next })
    return json(updated)
  }

  if (action === 'decide') {
    const id = int(b.id, 'id')
    const [request] = await query(
      `SELECT r.*, p.scope, p.sources, p.status AS partner_status FROM data_requests r JOIN partners p ON p.id = r.partner_id WHERE r.id = $1`, [id])
    if (!request) throw new HttpError(404, 'Request not found')
    const note = text(b.note) || null
    if (b.decision === 'reject') {
      if (!['pending', 'approved'].includes(request.status)) throw new HttpError(409, 'Request can no longer be rejected')
      await query(`UPDATE data_requests SET status='rejected', note=$2, decided_at=now() WHERE id=$1`, [id, note])
    } else if (b.decision === 'approve') {
      if (request.status !== 'pending') throw new HttpError(409, 'Request is not pending')
      if (!['approved', 'payment_pending', 'active'].includes(request.partner_status))
        throw new HttpError(409, 'Approve the partner first')
      const amount = int(b.amount_paise, 'amount')
      if (amount < 100) throw new HttpError(400, 'Minimum amount is ₹1')
      // Freeze the student set now, so later imports do not widen the purchase.
      const w = where([scopeOf({ scope: request.scope, sources: request.sources }), request.filters], [id])
      await query(`INSERT INTO request_students (request_id, student_id) SELECT $1::int, s.id FROM students s WHERE ${w.sql}
                   ON CONFLICT DO NOTHING`, w.params)
      await query(
        `UPDATE data_requests SET status='approved', amount_paise=$2, note=$3, decided_at=now(),
           record_count=(SELECT count(*) FROM request_students WHERE request_id=$1) WHERE id=$1`, [id, amount, note])
      await query(`UPDATE partners SET status='payment_pending' WHERE id=$1 AND status='approved'`, [request.partner_id])
    } else if (b.decision === 'markPaid') {
      if (request.status !== 'approved') throw new HttpError(409, 'Only approved requests can be marked paid')
      await query(`UPDATE data_requests SET status='paid', paid_at=now() WHERE id=$1`, [id])
      // A paid request activates the account, but never lifts a suspension.
      await query(`UPDATE partners SET status='active' WHERE id=$1 AND status IN ('approved','payment_pending')`, [request.partner_id])
    } else {
      throw new HttpError(400, 'Invalid decision')
    }
    await log(me.username, request.partner_id, `request_${b.decision}`, { requestId: id, note })
    return json({ ok: true })
  }

  throw new HttpError(404, 'Unknown action')
})
