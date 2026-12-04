import { DIM_LABELS, type Dim, type Filters } from '../../shared/types'

export const rupees = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')
export const date = (v: string | null) => (v ? new Date(v).toLocaleDateString('en-IN') : '—')
export const describe = (f: Filters) =>
  Object.entries(f).map(([k, v]) => `${DIM_LABELS[k as Dim]}: ${v.join(', ')}`).join(' · ') || 'All records'
