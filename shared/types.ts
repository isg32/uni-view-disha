// Shared by server and browser. No runtime dependencies.
export const SCALAR_DIMS = ['city', 'state', 'class', 'stream'] as const
export const ARRAY_DIMS = ['interests', 'college_interests', 'coaching_interests'] as const
export const DIMS = [...SCALAR_DIMS, ...ARRAY_DIMS] as const
export type Dim = (typeof DIMS)[number]

export const DIM_LABELS: Record<Dim, string> = {
  city: 'City', state: 'State', class: 'Class', stream: 'Stream / Subject',
  interests: 'Student interest', college_interests: 'College interest', coaching_interests: 'Coaching interest',
}

export const PII_FIELDS = ['name', 'phone', 'email', 'address'] as const

export const STATUSES = ['trial', 'pending_approval', 'approved', 'payment_pending', 'active', 'expired_suspended'] as const
export type Status = (typeof STATUSES)[number]
export const STATUS_LABELS: Record<Status, string> = {
  trial: 'Trial', pending_approval: 'Pending Approval', approved: 'Approved',
  payment_pending: 'Payment Pending', active: 'Active / Paid', expired_suspended: 'Expired / Suspended',
}

export const TRANSITIONS: Record<Status, Status[]> = {
  trial: ['pending_approval', 'approved', 'expired_suspended'],
  pending_approval: ['approved', 'trial', 'expired_suspended'],
  approved: ['payment_pending', 'active', 'expired_suspended'],
  payment_pending: ['active', 'approved', 'expired_suspended'],
  active: ['payment_pending', 'expired_suspended'],
  expired_suspended: ['trial', 'approved', 'active'],
}

export type Filters = Partial<Record<Dim, string[]>>

/** `count: null` means "fewer than the minimum", hidden from partners. */
export interface Bucket { value: string; count: number | null }
export interface Summary { total: number | null; minCount: number; breakdown: Record<Dim, Bucket[]> }

export interface Partner {
  id: number; partner_code: string; clerk_user_id: string; username: string; organisation: string
  authorized_email: string; status: Status; scope: Filters; sources: string[]; expires_at: string | null
}

export interface DataRequest {
  id: number; partner_id: number; partner_code?: string; organisation?: string
  filters: Filters; authorized_email: string; record_count: number; amount_paise: number | null
  status: 'pending' | 'approved' | 'rejected' | 'paid'; note: string | null
  created_at: string; decided_at: string | null; paid_at: string | null
}

export interface CodedStudent {
  ref_code: string; city: string; state: string; class: string; stream: string
  interests: string[]; college_interests: string[]; coaching_interests: string[]
}
