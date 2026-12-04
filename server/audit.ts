import { query } from './db.js'

export const log = (actor: string, partnerId: number | null, action: string, detail: object = {}) =>
  query('INSERT INTO activity_logs (actor, partner_id, action, detail) VALUES ($1,$2,$3,$4)', [
    actor, partnerId, action, JSON.stringify(detail),
  ])
