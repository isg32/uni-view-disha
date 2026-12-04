import { useState } from 'react'
import { DIMS, DIM_LABELS, STATUS_LABELS, type CodedStudent, type DataRequest, type Filters, type Partner } from '../../../shared/types'
import Segments from '../../components/Segments'
import Shell from '../../components/Shell'
import { useApi, useLoad } from '../../lib/api'
import { date, describe } from '../../lib/format'
import Requests from './Requests'

function Records({ filters }: { filters: Filters }) {
  const [page, setPage] = useState(1)
  const { data, error } = useLoad<{ rows: CodedStudent[]; pages: number; hidden: boolean }>(
    `partner?action=records&page=${page}&filters=${encodeURIComponent(JSON.stringify(filters))}`)
  if (error) return <div className="alert alert-error">{error}</div>
  if (!data) return null
  return (
    <div className="card" style={{ marginTop: 16, padding: 0 }}>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Reference code</th>{DIMS.map(d => <th key={d}>{DIM_LABELS[d]}</th>)}</tr></thead>
          <tbody>
            {data.rows.length === 0 && (
              <tr><td colSpan={DIMS.length + 1}><div className="table-empty">
                {data.hidden ? 'Segment too small to list.' : 'No matching records.'}
              </div></td></tr>
            )}
            {data.rows.map(r => (
              <tr key={r.ref_code}>
                <td>{r.ref_code}</td>
                {DIMS.map(d => <td key={d}>{[r[d]].flat().join(', ')}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {data.pages > 1 && (
          <div className="table-pagination">
            <span>Page {page} of {data.pages}</span>
            <div className="pagination-btns">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
              <button disabled={page >= data.pages} onClick={() => setPage(page + 1)}>›</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default function PartnerDashboard() {
  const api = useApi()
  const me = useLoad<Partner>('partner?action=me')
  const requests = useLoad<DataRequest[]>('partner?action=requests')
  const [filters, setFilters] = useState<Filters>({})
  const [message, setMessage] = useState('')

  const post = async (action: string, payload: object, done: string) => {
    setMessage('')
    try {
      await api(`partner?action=${action}`, payload)
      setMessage(done)
      me.reload()
      requests.reload()
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  const partner = me.data
  const canRequest = partner && ['approved', 'payment_pending', 'active'].includes(partner.status)

  return (
    <Shell subtitle={partner?.partner_code ?? 'Partner'}>
      {me.error ? <div className="alert alert-error">{me.error}</div> : !partner ? (
        <div className="loading-state"><div className="spinner" /></div>
      ) : (
        <>
          <div className="page-header">
            <h1>{partner.organisation || partner.partner_code}</h1>
            <p>
              {STATUS_LABELS[partner.status]} · {partner.authorized_email}
              {partner.expires_at && ` · expires ${date(partner.expires_at)}`}
            </p>
          </div>
          {partner.status === 'trial' && (
            <div className="alert alert-info">
              Trial access: explore counts and coded records. Student details stay hidden.{' '}
              <button className="btn btn-primary btn-sm" onClick={() => post('apply', {}, 'Sent to Disha for approval.')}>Apply for approval</button>
            </div>
          )}
          {message && <div className="alert alert-info">{message}</div>}

          <Segments endpoint="partner" filters={filters} onChange={setFilters} />

          {canRequest && (
            <button className="btn btn-primary" style={{ marginTop: 16 }} onClick={() => {
              if (window.confirm(`Request student data for: ${describe(filters)}?`))
                post('request', { filters }, 'Request sent. Disha will review it and set a price.')
            }}>
              Request this data
            </button>
          )}

          {/* key resets to page 1 when filters change */}
          <Records key={JSON.stringify(filters)} filters={filters} />

          <Requests requests={requests.data ?? []} onChange={() => { me.reload(); requests.reload() }} />
        </>
      )}
    </Shell>
  )
}
