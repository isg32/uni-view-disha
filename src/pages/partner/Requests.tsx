import { useState } from 'react'
import type { DataRequest } from '../../../shared/types'
import MockCheckout from '../../components/MockCheckout'
import { useApi } from '../../lib/api'
import { loadRazorpay, type CheckoutOptions, type Success } from '../../lib/checkout'
import { downloadRows } from '../../lib/export'
import { date, describe, rupees } from '../../lib/format'

interface OrderResponse {
  mode: 'mock' | 'razorpay'; key: string
  order: { id: string; amount: number; currency: string }
  prefill: { email: string; name: string }
}

export default function Requests({ requests, onChange }: { requests: DataRequest[]; onChange: () => void }) {
  const api = useApi()
  const [mock, setMock] = useState<CheckoutOptions | null>(null)
  const [message, setMessage] = useState('')

  const pay = async (r: DataRequest) => {
    setMessage('')
    try {
      const { mode, key, order, prefill } = await api<OrderResponse>('payments?action=order', { requestId: r.id })
      const options: CheckoutOptions = {
        key, order_id: order.id, amount: order.amount, currency: order.currency, prefill,
        name: 'Disha', description: `Data request #${r.id} · ${r.record_count} records`,
        handler: async (response: Success) => {
          setMock(null)
          try {
            await api('payments?action=verify', response)
            setMessage('Payment verified. Your download is ready.')
          } catch (e) {
            setMessage((e as Error).message)
          }
          onChange()
        },
        modal: { ondismiss: () => { setMock(null); onChange() } },
      }
      if (mode === 'mock') return setMock(options)
      await loadRazorpay()
      const checkout = new window.Razorpay!(options)
      checkout.on('payment.failed', f => setMessage(f.error.description))
      checkout.open()
    } catch (e) {
      const text = (e as Error).message
      setMessage(text === 'Online payment is not configured' ? 'Online payment is not available yet. Please contact Disha to pay.' : text)
    }
  }

  const download = async (r: DataRequest, type: 'csv' | 'xlsx') => {
    setMessage('')
    try {
      const res = await api<{ rows: Record<string, unknown>[]; licensedTo: string; partnerCode: string }>(`partner?action=download&id=${r.id}`)
      const rows = res.rows.map(row => ({ ...row, licensed_to: `${res.partnerCode} <${res.licensedTo}>` }))
      await downloadRows(rows, `disha-request-${r.id}`, type)
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="card-title">Your data requests</div>
      {message && <div className="alert alert-info">{message}</div>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>#</th><th>Data</th><th>Records</th><th>Status</th><th>Date</th><th /></tr></thead>
          <tbody>
            {requests.length === 0 && <tr><td colSpan={6}><div className="table-empty">No requests yet.</div></td></tr>}
            {requests.map(r => (
              <tr key={r.id}>
                <td>{r.id}</td>
                <td title={describe(r.filters)}>{describe(r.filters)}</td>
                <td>{r.record_count}</td>
                <td title={r.note ?? ''}>{r.status === 'approved' ? 'payment pending' : r.status}</td>
                <td>{date(r.created_at)}</td>
                <td>
                  {r.status === 'approved' && <button className="btn btn-primary btn-sm" onClick={() => pay(r)}>Pay {rupees(r.amount_paise!)}</button>}
                  {r.status === 'paid' && (
                    <>
                      <button className="btn btn-ghost btn-sm" onClick={() => download(r, 'csv')}>⬇ CSV</button>{' '}
                      <button className="btn btn-ghost btn-sm" onClick={() => download(r, 'xlsx')}>⬇ Excel</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {mock && <MockCheckout options={mock} onFailed={() => onChange()} />}
    </div>
  )
}
