import { requirePartner } from './auth.js'
import { log } from './audit.js'
import { query } from './db.js'
import { HttpError, body, handle, int, json, str } from './http.js'
import { config, createOrder, hmac, rzpId, signatureOk } from './razorpay.js'
import type { Partner } from '../shared/types.js'

/** Idempotent: both the browser callback and the webhook land here, in either order. */
async function settle(orderId: string, paymentId: string) {
  // One statement, so payment, request and account change together or not at all.
  const [r] = await query(
    `WITH pay AS (UPDATE payments SET status='captured', payment_id=$2 WHERE order_id=$1 AND status <> 'captured'
                  RETURNING request_id, amount_paise),
          req AS (UPDATE data_requests SET status='paid', paid_at=now()
                  WHERE id IN (SELECT request_id FROM pay) AND status='approved' RETURNING partner_id),
          act AS (UPDATE partners SET status='active'
                  WHERE id IN (SELECT partner_id FROM req) AND status IN ('approved','payment_pending') RETURNING id)
     SELECT (SELECT amount_paise FROM pay) AS amount, (SELECT partner_id FROM req) AS partner_id`,
    [orderId, paymentId])
  if (r.amount === null) return // already processed
  // Money taken for a request that was no longer payable needs a manual refund.
  await log('razorpay', r.partner_id, r.partner_id ? 'payment_captured' : 'payment_needs_refund',
    { orderId, paymentId, amount: r.amount })
}

async function webhook(raw: string, signature: string, eventId: string) {
  const { webhookSecret } = config()
  if (!signatureOk(raw, signature, webhookSecret)) throw new HttpError(400, 'Invalid signature')
  if (eventId && (await query('SELECT 1 FROM webhook_events WHERE event_id=$1', [eventId])).length) return
  const event = JSON.parse(raw)
  const entity = event.payload?.payment?.entity
  if (entity?.order_id) {
    const [payment] = await query('SELECT * FROM payments WHERE order_id=$1', [entity.order_id])
    if (payment && (event.event === 'payment.captured' || event.event === 'order.paid')) {
      if (entity.amount !== payment.amount_paise) throw new HttpError(400, 'Amount mismatch')
      await settle(entity.order_id, entity.id)
    } else if (payment && event.event === 'payment.failed') {
      await query(`UPDATE payments SET status='failed' WHERE order_id=$1 AND status='created'`, [entity.order_id])
      await log('razorpay', null, 'payment_failed', { orderId: entity.order_id, paymentId: entity.id })
    }
  }
  // Recorded only after success, so Razorpay's retry of a failed delivery is processed.
  if (eventId) await query('INSERT INTO webhook_events (event_id) VALUES ($1) ON CONFLICT DO NOTHING', [eventId])
}

async function ownPayment(partner: Partner, orderId: string) {
  const [payment] = await query(
    `SELECT p.* FROM payments p JOIN data_requests r ON r.id = p.request_id WHERE p.order_id=$1 AND r.partner_id=$2`,
    [orderId, partner.id])
  if (!payment) throw new HttpError(403, 'Unknown order')
  return payment
}

/** Mock only: plays the part of Razorpay's servers, including delivering the signed webhook. */
async function mockPay(partner: Partner, orderId: string, outcome: unknown) {
  const { mode, keySecret, webhookSecret } = config()
  if (mode !== 'mock') throw new HttpError(404, 'Unknown action')
  const payment = await ownPayment(partner, orderId)
  const paymentId = rzpId('pay')
  const ok = outcome === 'success'
  const now = Math.floor(Date.now() / 1000)
  const entity = {
    id: paymentId, entity: 'payment', amount: payment.amount_paise, currency: 'INR',
    status: ok ? 'captured' : 'failed', order_id: orderId, invoice_id: null, international: false, method: 'upi',
    amount_refunded: 0, refund_status: null, captured: ok, description: null, card_id: null, bank: null, wallet: null,
    vpa: 'success@razorpay', email: partner.authorized_email, contact: '+919999999999', notes: [],
    fee: ok ? 0 : null, tax: ok ? 0 : null,
    error_code: ok ? null : 'BAD_REQUEST_ERROR', error_description: ok ? null : 'Payment failed (test)',
    error_source: ok ? null : 'customer', error_step: ok ? null : 'payment_authentication',
    error_reason: ok ? null : 'payment_failed', acquirer_data: {}, created_at: now,
  }
  // A successful order sends both events, as Razorpay does.
  const order = { id: orderId, entity: 'order', amount: payment.amount_paise, amount_paid: payment.amount_paise, amount_due: 0, currency: 'INR', status: 'paid' }
  for (const event of ok ? ['payment.captured', 'order.paid'] : ['payment.failed']) {
    const withOrder = event === 'order.paid'
    const raw = JSON.stringify({
      entity: 'event', account_id: 'acc_mock', event, contains: withOrder ? ['payment', 'order'] : ['payment'],
      payload: { payment: { entity }, ...(withOrder && { order: { entity: order } }) }, created_at: now,
    })
    await webhook(raw, hmac(raw, webhookSecret), rzpId('evt'))
  }
  if (ok) {
    return json({
      razorpay_payment_id: paymentId, razorpay_order_id: orderId,
      razorpay_signature: hmac(`${orderId}|${paymentId}`, keySecret),
    })
  }
  return json({
    error: {
      code: 'BAD_REQUEST_ERROR', description: 'Payment failed (test)', source: 'customer',
      step: 'payment_authentication', reason: 'payment_failed', metadata: { order_id: orderId, payment_id: paymentId },
    },
  })
}

export default handle(async (req, url) => {
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed')
  const action = url.searchParams.get('action')

  // Razorpay calls this without a session; the signature over the raw body is the authentication.
  if (action === 'webhook') {
    await webhook(await req.text(), req.headers.get('x-razorpay-signature') ?? '', req.headers.get('x-razorpay-event-id') ?? '')
    return json({ status: 'ok' })
  }

  const partner = await requirePartner(req)
  const b = await body(req)

  if (action === 'order') {
    const { mode, keyId } = config()
    const requestId = int(b.requestId, 'requestId')
    const [request] = await query('SELECT * FROM data_requests WHERE id=$1 AND partner_id=$2', [requestId, partner.id])
    if (!request) throw new HttpError(403, 'Not your request')
    if (request.status !== 'approved') throw new HttpError(409, 'This request is not awaiting payment')
    // Amount comes from the database only.
    const order = await createOrder(request.amount_paise, `request_${requestId}`, { partner_code: partner.partner_code })
    await query('INSERT INTO payments (order_id, request_id, amount_paise) VALUES ($1,$2,$3)', [order.id, requestId, order.amount])
    await log(partner.partner_code, partner.id, 'payment_order', { requestId, orderId: order.id })
    return json({ mode, key: keyId, order, prefill: { email: partner.authorized_email, name: partner.organisation } })
  }

  if (action === 'verify') {
    const orderId = str(b.razorpay_order_id, 'order id')
    const paymentId = str(b.razorpay_payment_id, 'payment id')
    await ownPayment(partner, orderId)
    if (!signatureOk(`${orderId}|${paymentId}`, str(b.razorpay_signature, 'signature'), config().keySecret))
      throw new HttpError(400, 'Payment verification failed')
    await settle(orderId, paymentId)
    return json({ ok: true })
  }

  if (action === 'mock-pay') return mockPay(partner, str(b.order_id, 'order id'), b.outcome)

  throw new HttpError(404, 'Unknown action')
})
