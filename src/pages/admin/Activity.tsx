import { useLoad } from '../../lib/api'

interface Entry { id: number; actor: string; partner_code: string | null; action: string; detail: object; created_at: string }

export default function Activity() {
  const { data, error } = useLoad<Entry[]>('admin?action=activity')
  return (
    <div>
      <div className="page-header"><h1>Activity Log</h1><p>Latest 300 events.</p></div>
      {error && <div className="alert alert-error">{error}</div>}
      <div className="card" style={{ padding: 0 }}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>By</th><th>Partner</th><th>Action</th><th>Detail</th></tr></thead>
            <tbody>
              {data?.map(a => (
                <tr key={a.id}>
                  <td>{new Date(a.created_at).toLocaleString('en-IN')}</td>
                  <td>{a.actor}</td>
                  <td>{a.partner_code ?? '—'}</td>
                  <td>{a.action}</td>
                  <td title={JSON.stringify(a.detail)}>{JSON.stringify(a.detail)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
