import { useState, type FormEvent } from 'react'
import { DIMS, DIM_LABELS, STATUS_LABELS, TRANSITIONS, type Filters, type Partner, type Status } from '../../../shared/types'
import { useApi, useLoad } from '../../lib/api'
import { describe } from '../../lib/format'

const EMPTY = { partner_code: '', username: '', password: '', sources: '', organisation: '', authorized_email: '', expires_at: '' }

const toText = (scope: Filters) => Object.fromEntries(DIMS.map(d => [d, scope[d]?.join(', ') ?? '']))
const toScope = (text: Record<string, string>) =>
  Object.fromEntries(DIMS.map(d => [d, (text[d] ?? '').split(',').map(v => v.trim()).filter(Boolean)]).filter(([, v]) => v.length))

const FIELDS: [keyof typeof EMPTY, string, string, string][] = [
  ['partner_code', 'Partner ID', 'DISHA-P001', 'text'],
  ['organisation', 'Organisation', 'ABC Institute', 'text'],
  ['authorized_email', 'Authorized email (needed for data requests)', 'admissions@abc.edu', 'email'],
  ['username', 'Login username', 'abc_institute', 'text'],
  ['password', 'Password', 'Min. 8 characters', 'password'],
  ['sources', 'Student lists (blank = sees nothing)', 'glauniversity', 'text'],
  ['expires_at', 'Access expires (optional)', '', 'date'],
]

export default function Partners() {
  const api = useApi()
  const { data, error, reload } = useLoad<Partner[]>('admin?action=partners')
  const [editing, setEditing] = useState<Partner | 'new' | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [scope, setScope] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')

  const open = (p: Partner | 'new') => {
    setEditing(p)
    setMessage('')
    setForm(p === 'new' ? EMPTY : {
      ...EMPTY, partner_code: p.partner_code, organisation: p.organisation, username: p.username, sources: p.sources.join(', '),
      authorized_email: p.authorized_email, expires_at: p.expires_at?.slice(0, 10) ?? '',
    })
    setScope(toText(p === 'new' ? {} : p.scope))
  }

  const run = async (action: string, payload: object) => {
    setMessage('')
    try {
      const res = await api<{ linkedExisting?: boolean }>(`admin?action=${action}`, payload)
      setEditing(null)
      if (res.linkedExisting) setMessage('Linked an existing login. Its password was not changed.')
      reload()
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const payload = { ...form, expires_at: form.expires_at ? `${form.expires_at}T23:59:59+05:30` : '', scope: toScope(scope) }
    if (editing === 'new') run('createPartner', payload)
    else if (editing) run('updatePartner', { ...payload, id: editing.id })
  }

  return (
    <div>
      <div className="page-header">
        <h1>Partners</h1>
        <p>Create accounts, approve or suspend, and control what each partner can see.</p>
      </div>
      <button className="btn btn-primary btn-sm" style={{ marginBottom: 12 }} onClick={() => open('new')}>+ Add partner</button>
      {(message || error) && <div className="alert alert-info">{message || error}</div>}

      {editing && (
        <form className="card" style={{ marginBottom: 16 }} onSubmit={submit}>
          <div className="card-title">{editing === 'new' ? 'New partner' : `Edit ${editing.partner_code}`}</div>
          <div className="form-grid">
            {FIELDS.filter(([k]) => editing === 'new' || !['partner_code', 'username', 'password'].includes(k)).map(([key, label, placeholder, type]) => (
              <label className="form-group" key={key}>
                <span className="form-label">{label}</span>
                <input className="form-input" type={type} placeholder={placeholder} value={form[key]} required={['partner_code', 'username', 'password'].includes(key)}
                  onChange={e => setForm({ ...form, [key]: e.target.value })} />
              </label>
            ))}
          </div>
          <div className="card-title">Narrow further (comma separated, blank = no extra limit)</div>
          <div className="form-grid">
            {DIMS.map(d => (
              <label className="form-group" key={d}>
                <span className="form-label">{DIM_LABELS[d]}</span>
                <input className="form-input" placeholder="All" value={scope[d] ?? ''} onChange={e => setScope({ ...scope, [d]: e.target.value })} />
              </label>
            ))}
          </div>
          <p className="form-hint">Values must match the data exactly, as shown on the Overview page.</p>
          <button className="btn btn-primary btn-sm">Save</button>{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>Cancel</button>
        </form>
      )}

      <div className="card" style={{ padding: 0 }}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Partner</th><th>Authorized email</th><th>Access</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data?.length === 0 && <tr><td colSpan={5}><div className="table-empty">No partners yet.</div></td></tr>}
              {data?.map(p => (
                <tr key={p.id}>
                  <td><div className="user-email">{p.partner_code}</div><div className="user-id">{p.organisation} · {p.username}</div></td>
                  <td>{p.authorized_email}</td>
                  <td title={describe(p.scope)}>{p.sources.join(', ') || 'No list'}{Object.keys(p.scope).length > 0 && ` · ${describe(p.scope)}`}</td>
                  <td>
                    <select className="form-select" value={p.status} onChange={e => {
                      const status = e.target.value as Status
                      if (window.confirm(`Change ${p.partner_code} to ${STATUS_LABELS[status]}?`)) run('updatePartner', { id: p.id, status })
                    }}>
                      {[p.status, ...TRANSITIONS[p.status]].map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                    </select>
                  </td>
                  <td><button className="btn btn-ghost btn-sm" onClick={() => open(p)}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
