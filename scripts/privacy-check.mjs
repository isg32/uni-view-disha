// Runs the real handlers against an in-process Postgres with a fake sign-in. Usage: npm test
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { setQuery } from '../.test-build/server/db.js'
import { setVerifier } from '../.test-build/server/auth.js'
import { hmac } from '../.test-build/server/razorpay.js'
import admin from '../.test-build/server/admin.js'
import partner from '../.test-build/server/partner.js'
import payments from '../.test-build/server/payments.js'

Object.assign(process.env, { PAYMENTS_MODE: 'mock', RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: 'ks', RAZORPAY_WEBHOOK_SECRET: 'ws' })
const db = new PGlite()
await db.exec(readFileSync('db/schema.sql', 'utf8'))
setQuery(async (sql, params) => (await db.query(sql, params)).rows)
setVerifier(async token => {
  if (!['boss', 'p1', 'p2'].includes(token)) throw new Error('bad token')
  return { userId: token, username: token, role: token === 'boss' ? 'admin' : 'user' }
})

async function call(handler, action, { as, body, raw, headers = {}, query = {} } = {}) {
  const url = 'http://x/api?' + new URLSearchParams({ action, ...query })
  const res = await handler(new Request(url, {
    method: body || raw ? 'POST' : 'GET',
    headers: { ...(as && { authorization: `Bearer ${as}` }), ...headers },
    body: raw ?? (body && JSON.stringify(body)),
  }))
  return { status: res.status, data: await res.json() }
}
const ok = async (...a) => { const r = await call(...a); assert.ok(r.status < 300, `${a[1]}: ${r.status} ${r.data.error}`); return r.data }
const fails = async (status, ...a) => assert.equal((await call(...a)).status, status, `${a[1]} should be ${status}`)

for (const id of [1, 2]) {
  await db.query(`INSERT INTO partners (partner_code, clerk_user_id, authorized_email, sources) VALUES ($1,$2,$3,$4)`, [`P${id}`, `p${id}`, `p${id}@x.in`, [id === 1 ? 'a' : 'b']])
}
const rows = Array.from({ length: 40 }, (_, i) => ({
  name: `Secret${i}`, phone: `98000000${String(i).padStart(2, '0')}`, email: `s${i}@pii.test`, address: 'Hidden Lane',
  city: i < 3 ? 'Surat' : 'Delhi', class: '12', interests: 'Engineering; Medical', extra: { aadhaar: 'zzz' }, sources: 'a',
}))
assert.equal((await ok(admin, 'import', { as: 'boss', body: { rows } })).imported, 40)
await ok(admin, 'import', { as: 'boss', body: { rows } })
assert.equal((await ok(admin, 'summary', { as: 'boss' })).total, 40, 're-import must not duplicate')

// A partner sees only its own list; no list means nothing; the list cannot be chosen by the caller
const others = Array.from({ length: 15 }, (_, i) => ({ name: `Other${i}`, phone: `97000000${String(i).padStart(2, '0')}`, city: 'Delhi', sources: 'b' }))
await ok(admin, 'import', { as: 'boss', body: { rows: others } })
assert.equal((await ok(partner, 'summary', { as: 'p1' })).total, 40)
assert.equal((await ok(partner, 'summary', { as: 'p2' })).total, 15)
await fails(400, partner, 'summary', { as: 'p1', query: { filters: '{"owner":["b"]}' } })
await db.query(`UPDATE partners SET sources='{}' WHERE id=2`)
assert.equal((await ok(partner, 'summary', { as: 'p2' })).total, 0)

// Authentication and roles
await fails(401, admin, 'summary')
await fails(401, partner, 'me', { as: 'forged' })
await fails(403, admin, 'summary', { as: 'p1' })
await fails(403, admin, 'updatePartner', { as: 'p1', body: { id: 1, status: 'active' } })
await fails(403, partner, 'me', { as: 'boss' })

// No personal data for partners, small counts hidden, filters allowlisted
const noPii = data => assert.doesNotMatch(JSON.stringify(data), /Secret|pii\.test|98000000|Hidden Lane|aadhaar/)
const sum = await ok(partner, 'summary', { as: 'p1' })
noPii(sum)
assert.equal(sum.breakdown.city.find(b => b.value === 'Surat').count, null)
const rec = await ok(partner, 'records', { as: 'p1' })
assert.equal(rec.rows.length, 40)
noPii(rec)
assert.equal((await ok(partner, 'records', { as: 'p1', query: { filters: '{"city":["Surat"]}' } })).rows.length, 0)
await fails(400, partner, 'summary', { as: 'p1', query: { filters: '{"name":["Secret1"]}' } })
await fails(400, partner, 'summary', { as: 'p1', query: { filters: '{"city":"Delhi"}' } })

// Request, approval, payment, download
const delhi = { filters: { city: ['Delhi'] } }
await db.query(`UPDATE partners SET status='approved', authorized_email='' WHERE id=2`)
await fails(403, partner, 'request', { as: 'p2', body: delhi })
await fails(403, partner, 'request', { as: 'p1', body: delhi })
await ok(partner, 'apply', { as: 'p1', body: {} })
await ok(admin, 'updatePartner', { as: 'boss', body: { id: 1, status: 'approved' } })
const request = await ok(partner, 'request', { as: 'p1', body: delhi })
const dl = { query: { id: request.id } }
await fails(403, partner, 'download', { as: 'p1', ...dl })
await fails(409, payments, 'order', { as: 'p1', body: { requestId: request.id } })
await ok(admin, 'decide', { as: 'boss', body: { id: request.id, decision: 'approve', amount_paise: 50000 } })
await fails(403, partner, 'download', { as: 'p1', ...dl })
await fails(403, payments, 'order', { as: 'p2', body: { requestId: request.id } })
const { order } = await ok(payments, 'order', { as: 'p1', body: { requestId: request.id, amount: 1 } })
assert.equal(order.amount, 50000, 'amount comes from the database')

const failed = await ok(payments, 'mock-pay', { as: 'p1', body: { order_id: order.id, outcome: 'failure' } })
assert.ok(failed.error)
await fails(403, partner, 'download', { as: 'p1', ...dl })
await fails(400, payments, 'verify', { as: 'p1', body: { razorpay_order_id: order.id, razorpay_payment_id: 'pay_x', razorpay_signature: 'tampered' } })
await fails(400, payments, 'webhook', { raw: '{}', headers: { 'x-razorpay-signature': 'bad' } })

// Webhook alone completes the payment, and a replay changes nothing
const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: order.id, amount: 50000 } } } })
const hook = { raw, headers: { 'x-razorpay-signature': hmac(raw, 'ws'), 'x-razorpay-event-id': 'evt_1' } }
await ok(payments, 'webhook', hook)
await ok(payments, 'webhook', hook)
await ok(payments, 'verify', { as: 'p1', body: { razorpay_order_id: order.id, razorpay_payment_id: 'pay_1', razorpay_signature: hmac(`${order.id}|pay_1`, 'ks') } })
assert.equal((await db.query(`SELECT count(*)::int n FROM activity_logs WHERE action='payment_captured'`)).rows[0].n, 1)

const file = await ok(partner, 'download', { as: 'p1', ...dl })
assert.equal(file.rows.length, 37)
assert.ok(file.rows[0].name.startsWith('Secret'))
await fails(403, partner, 'download', { as: 'p2', ...dl })

await ok(admin, 'updatePartner', { as: 'boss', body: { id: 1, status: 'expired_suspended' } })
await fails(403, partner, 'download', { as: 'p1', ...dl })
await fails(403, partner, 'summary', { as: 'p1' })

process.env.PAYMENTS_MODE = 'razorpay'
await fails(404, payments, 'mock-pay', { as: 'p2', body: { order_id: order.id, outcome: 'success' } })

console.log('All privacy and payment checks passed.')
