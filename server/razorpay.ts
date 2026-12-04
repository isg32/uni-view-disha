// Gateway layer. `mock` and `razorpay` share every contract: order object, signatures and webhooks.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { HttpError } from './http.js'

export interface Order {
  id: string; entity: 'order'; amount: number; amount_paid: number; amount_due: number; currency: string
  receipt: string; offer_id: string | null; status: 'created' | 'attempted' | 'paid'; attempts: number
  notes: Record<string, string>; created_at: number
}

export function config() {
  const mode = process.env.PAYMENTS_MODE
  const { RAZORPAY_KEY_ID: keyId, RAZORPAY_KEY_SECRET: keySecret, RAZORPAY_WEBHOOK_SECRET: webhookSecret } = process.env
  if ((mode !== 'mock' && mode !== 'razorpay') || !keyId || !keySecret || !webhookSecret)
    throw new HttpError(503, 'Online payment is not configured')
  return { mode, keyId, keySecret, webhookSecret }
}

export const hmac = (data: string, secret: string) => createHmac('sha256', secret).update(data).digest('hex')

export function signatureOk(data: string, signature: string, secret: string) {
  const expected = Buffer.from(hmac(data, secret))
  const given = Buffer.from(signature)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
export const rzpId = (prefix: string) => `${prefix}_` + [...randomBytes(14)].map(b => ALPHABET[b % ALPHABET.length]).join('')

export async function createOrder(amount: number, receipt: string, notes: Record<string, string>): Promise<Order> {
  const { mode, keyId, keySecret } = config()
  if (mode === 'mock') {
    return {
      id: rzpId('order'), entity: 'order', amount, amount_paid: 0, amount_due: amount, currency: 'INR',
      receipt, offer_id: null, status: 'created', attempts: 0, notes, created_at: Math.floor(Date.now() / 1000),
    }
  }
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64'),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ amount, currency: 'INR', receipt, notes }),
  })
  if (!res.ok) {
    console.error('Razorpay order failed', res.status, await res.text())
    throw new HttpError(502, 'Payment gateway error')
  }
  return res.json() as Promise<Order>
}
