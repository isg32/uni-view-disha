import { useState } from 'react'
import type { CheckoutOptions, Failure, Success } from '../lib/checkout'
import { useApi } from '../lib/api'
import { rupees } from '../lib/format'

interface Props { options: CheckoutOptions; onFailed: (f: Failure) => void }

export default function MockCheckout({ options, onFailed }: Props) {
  const api = useApi()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const pay = async (outcome: 'success' | 'failure') => {
    setBusy(true)
    setError('')
    try {
      const res = await api<Success | Failure>('payments?action=mock-pay', { order_id: options.order_id, outcome })
      if ('error' in res) {
        setError(res.error.description)
        onFailed(res)
      } else options.handler(res)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="card modal">
        <div className="alert alert-info">TEST PAYMENT — no money is charged.</div>
        <h2>{options.name}</h2>
        <p>{options.description}</p>
        <div className="stat-value">{rupees(options.amount)}</div>
        <p className="form-hint">{options.order_id}</p>
        {error && <div className="alert alert-error">{error}</div>}
        <button className="btn btn-primary" disabled={busy} onClick={() => pay('success')}>Simulate success</button>{' '}
        <button className="btn btn-danger" disabled={busy} onClick={() => pay('failure')}>Simulate failure</button>{' '}
        <button className="btn btn-ghost" disabled={busy} onClick={options.modal.ondismiss}>Close</button>
      </div>
    </div>
  )
}
