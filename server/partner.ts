import { requirePartner } from './auth.js'
import { log } from './audit.js'
import { query } from './db.js'
import { MIN_COUNT, count, parseFilters, scopeOf, summary, where } from './filters.js'
import { HttpError, body, handle, int, json } from './http.js'
import type { Partner } from '../shared/types.js'

const PAGE = 50
const CAN_REQUEST = ['approved', 'payment_pending', 'active']

/** The only query that selects personal information for a partner. */
async function entitledRows(partner: Partner, requestId: number) {
  const [request] = await query('SELECT * FROM data_requests WHERE id = $1 AND partner_id = $2', [requestId, partner.id])
  if (!request) throw new HttpError(403, 'Not your request')
  if (request.status !== 'paid') throw new HttpError(403, 'This request is not paid')
  if (partner.status !== 'active') throw new HttpError(403, 'Partner account is not active')
  const w = where([scopeOf(partner)], [requestId])
  return query(
    `SELECT s.ref_code, s.name, s.phone, s.email, s.address, s.city, s.state, s.class, s.stream,
            s.interests, s.college_interests, s.coaching_interests
       FROM request_students rs JOIN students s ON s.id = rs.student_id
      WHERE rs.request_id = $1 AND ${w.sql} ORDER BY s.id`, w.params)
}

export default handle(async (req, url) => {
  const partner = await requirePartner(req)
  const action = url.searchParams.get('action')
  const get = req.method === 'GET'

  if (get && action === 'me') {
    await log(partner.partner_code, partner.id, 'dashboard_open')
    const { partner_code, organisation, authorized_email, status, scope, sources, expires_at } = partner
    return json({ partner_code, organisation, authorized_email, status, scope, sources, expires_at })
  }

  if (get && action === 'summary') {
    const filters = parseFilters(url.searchParams.get('filters'))
    return json(await summary([scopeOf(partner), filters], true))
  }

  if (get && action === 'records') {
    const filters = parseFilters(url.searchParams.get('filters'))
    const page = int(url.searchParams.get('page') ?? 1, 'page')
    const total = await count([scopeOf(partner), filters])
    // A list of a tiny segment would reveal the count that `summary` hides.
    if (total < MIN_COUNT) return json({ rows: [], page, pages: 0, hidden: total > 0 })
    const w = where([scopeOf(partner), filters])
    const rows = await query(
      `SELECT s.ref_code, s.city, s.state, s.class, s.stream, s.interests, s.college_interests, s.coaching_interests
         FROM students s WHERE ${w.sql} ORDER BY s.ref_code LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, w.params)
    return json({ rows, page, pages: Math.ceil(total / PAGE), hidden: false })
  }

  if (get && action === 'requests') {
    return json(await query('SELECT * FROM data_requests WHERE partner_id = $1 ORDER BY id DESC', [partner.id]))
  }

  if (get && action === 'download') {
    const id = int(url.searchParams.get('id'), 'id')
    const rows = await entitledRows(partner, id)
    await log(partner.partner_code, partner.id, 'download', { requestId: id, rows: rows.length })
    const [request] = await query('SELECT authorized_email FROM data_requests WHERE id = $1', [id])
    return json({ rows, licensedTo: request.authorized_email, partnerCode: partner.partner_code })
  }

  if (req.method === 'POST' && action === 'apply') {
    if (partner.status !== 'trial') throw new HttpError(409, 'Approval already requested or granted')
    await query(`UPDATE partners SET status = 'pending_approval' WHERE id = $1`, [partner.id])
    await log(partner.partner_code, partner.id, 'apply_for_approval')
    return json({ ok: true })
  }

  if (req.method === 'POST' && action === 'request') {
    if (!CAN_REQUEST.includes(partner.status)) throw new HttpError(403, 'Your account must be approved before requesting data')
    if (!partner.authorized_email) throw new HttpError(403, 'Ask Disha to add your authorized email first')
    const filters = parseFilters((await body(req)).filters)
    const total = await count([scopeOf(partner), filters])
    if (total < MIN_COUNT) throw new HttpError(400, `A request needs at least ${MIN_COUNT} matching records`)
    const [created] = await query(
      `INSERT INTO data_requests (partner_id, filters, authorized_email, record_count)
       VALUES ($1,$2,$3,$4) RETURNING *`,
      [partner.id, JSON.stringify(filters), partner.authorized_email, total])
    await log(partner.partner_code, partner.id, 'data_request', { requestId: created.id, filters, count: total })
    return json(created, 201)
  }

  throw new HttpError(404, 'Unknown action')
})
