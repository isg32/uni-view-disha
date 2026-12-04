import { DIMS, DIM_LABELS, type Dim, type Filters, type Summary } from '../../shared/types'
import { useLoad } from '../lib/api'
import { describe } from '../lib/format'

interface Props { endpoint: 'admin' | 'partner'; filters: Filters; onChange: (f: Filters) => void }

/** Total plus a count per value of every dimension. Clicking a value filters by it. */
export default function Segments({ endpoint, filters, onChange }: Props) {
  const { data, error, loading } = useLoad<Summary>(
    `${endpoint}?action=summary&filters=${encodeURIComponent(JSON.stringify(filters))}`)

  const toggle = (dim: Dim, value: string) => {
    const current = filters[dim] ?? []
    const next = current.includes(value) ? current.filter(v => v !== value) : [...current, value]
    const out = { ...filters, [dim]: next }
    if (!next.length) delete out[dim]
    onChange(out)
  }
  const show = (n: number | null) => (n === null ? `<${data?.minCount}` : n.toLocaleString('en-IN'))

  if (error) return <div className="alert alert-error">{error}</div>
  if (!data) return <div className="loading-state"><div className="spinner" /><span>Counting…</span></div>

  return (
    <div style={{ opacity: loading ? 0.5 : 1 }}>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="stat-label">Matching students</div>
        <div className="stat-value">{show(data.total)}</div>
        <div className="form-hint">{describe(filters)}</div>
        {Object.keys(filters).length > 0 && (
          <button className="btn btn-ghost btn-sm" onClick={() => onChange({})}>Clear filters</button>
        )}
      </div>
      <div className="segment-grid">
        {DIMS.map(dim => {
          const buckets = data.breakdown[dim]
          // Keep selected values visible so they can be unticked.
          const missing = (filters[dim] ?? []).filter(v => !buckets.some(b => b.value === v))
          const rows = [...missing.map(value => ({ value, count: 0 as number | null })), ...buckets]
          return (
            <div className="card segment" key={dim}>
              <div className="card-title">{DIM_LABELS[dim]}</div>
              <div className="segment-list">
                {rows.length === 0 && <div className="form-hint">No data</div>}
                {rows.map(b => (
                  <label key={b.value} className="segment-row">
                    <input type="checkbox" checked={filters[dim]?.includes(b.value) ?? false} onChange={() => toggle(dim, b.value)} />
                    <span>{b.value}</span>
                    <strong>{show(b.count)}</strong>
                  </label>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
