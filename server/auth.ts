import { createClerkClient, verifyToken } from '@clerk/backend'
import { HttpError } from './http.js'
import { query } from './db.js'
import type { Partner } from '../shared/types.js'

export interface Identity { userId: string; role: string; username: string }

export function clerk() {
  if (!process.env.CLERK_SECRET_KEY) throw new Error('CLERK_SECRET_KEY is not set')
  return createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY })
}

let verifier = async (token: string): Promise<Identity> => {
  const claims = await verifyToken(token, { secretKey: process.env.CLERK_SECRET_KEY })
  // Role is read from Clerk on every request, never from anything the browser sends.
  const user = await clerk().users.getUser(claims.sub)
  return { userId: user.id, role: String(user.publicMetadata.role ?? ''), username: user.username ?? '' }
}

export function setVerifier(v: typeof verifier) { verifier = v }

export async function authenticate(req: Request): Promise<Identity> {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1]
  if (!token) throw new HttpError(401, 'Sign in required')
  try {
    return await verifier(token)
  } catch {
    throw new HttpError(401, 'Invalid or expired session')
  }
}

export async function requireAdmin(req: Request) {
  const me = await authenticate(req)
  if (me.role !== 'admin') throw new HttpError(403, 'Admin access required')
  return me
}

export const isExpired = (p: Pick<Partner, 'status' | 'expires_at'>) =>
  p.status === 'expired_suspended' || (!!p.expires_at && new Date(p.expires_at).getTime() < Date.now())

/** Partner identity comes only from the verified session. */
export async function requirePartner(req: Request) {
  const me = await authenticate(req)
  const [partner] = await query('SELECT * FROM partners WHERE clerk_user_id = $1', [me.userId])
  if (!partner) throw new HttpError(403, 'No partner account is linked to this login')
  if (isExpired(partner as Partner)) throw new HttpError(403, 'Partner access is expired or suspended')
  return partner as Partner
}
