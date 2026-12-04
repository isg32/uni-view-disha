import { useState } from 'react'
import type { DataRequest } from '../../../shared/types'
import { useApi, useLoad } from '../../lib/api'
import { date, describe, rupees } from '../../lib/format'

export default function Requests() {
  const api = useApi()
  const { data, error, reload } = useLoad<DataRequest[]>('admin?action=requests')
  const [message, setMessage] = useState('')

  const decide = async (id: number, decision: 'approve' | 'reject' | 'markPaid') => {
    let amount_paise: number | undefined
    if (decision === 'approve') {
      const input = window.prompt('Price for this data (₹)')
      if (!input) return
      amount_paise = Math.round(Number(input) * 100)
    } else if (!window.confirm(decision === 'reject' ? 'Reject this request?' : 'Mark as paid (offline payment)?')) return
    setMessage('')
    try {
      await api('admin?action=decide', { id, decision, amount_paise })
      reload()
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  return (
    <div>
      <div className="page-header"><h1>Data Requests</h1><p>Which partner asked for which data, and its payment status.</p></div>
      {(message || error) && <div className="alert alert-error">{message || error}</div>}
      <div className="card" style={{ padding: 0 }}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>#</th><th>Partner</th><th>Data</th><th>Records</th><th>Email</th><th>Amount</th><th>Status</th><th>Date</th><th /></tr></thead>
            <tbody>
              {data?.length === 0 && <tr><td colSpan={9}><div className="table-empty">No requests yet.</div></td></tr>}
              {data?.map(r => (
                <tr key={r.id}>
                  <td>{r.id}</td>
                  <td>{r.partner_code}</td>
                  <td title={describe(r.filters)}>{describe(r.filters)}</td>
                  <td>{r.record_count}</td>
                  <td>{r.authorized_email}</td>
                  <td>{r.amount_paise ? rupees(r.amount_paise) : '—'}</td>
                  <td>{r.status}</td>
                  <td>{date(r.created_at)}</td>
                  <td>
                    {r.status === 'pending' && <button className="btn btn-primary btn-sm" onClick={() => decide(r.id, 'approve')}>Approve</button>}{' '}
                    {r.status === 'approved' && <button className="btn btn-ghost btn-sm" onClick={() => decide(r.id, 'markPaid')}>Mark paid</button>}{' '}
                    {(r.status === 'pending' || r.status === 'approved') && <button className="btn btn-danger btn-sm" onClick={() => decide(r.id, 'reject')}>Reject</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
