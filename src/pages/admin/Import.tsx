import { useState } from 'react'
import Papa from 'papaparse'
import { DIMS, DIM_LABELS, PII_FIELDS } from '../../../shared/types'
import { useApi } from '../../lib/api'

const BATCH = 1000
const FIELDS = [...PII_FIELDS, ...DIMS]
const label = (f: string) => (DIM_LABELS as Record<string, string>)[f] ?? `${f[0].toUpperCase()}${f.slice(1)} (private)`
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')
const ALIASES: Record<string, string[]> = {
  name: ['name', 'studentname', 'fullname'], phone: ['phone', 'mobile', 'mobileno', 'mobilenumber', 'contact', 'contactno'],
  email: ['email', 'emailid'], class: ['class', 'standard', 'grade'], stream: ['stream', 'subject'],
  interests: ['interest', 'interests', 'studentinterest', 'courseinterest'],
  college_interests: ['collegeinterest', 'college', 'collegeinterests'],
  coaching_interests: ['coachinginterest', 'coaching', 'institutioninterest'],
}

export default function Import() {
  const api = useApi()
  const [file, setFile] = useState<{ name: string; headers: string[]; rows: Record<string, string>[] } | null>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [list, setList] = useState('')
  const [status, setStatus] = useState('')

  const choose = (f?: File) => {
    if (!f) return
    setStatus('')
    Papa.parse<Record<string, string>>(f, {
      header: true,
      skipEmptyLines: true,
      complete: result => {
        const headers = result.meta.fields ?? []
        setFile({ name: f.name, headers, rows: result.data })
        setMapping(Object.fromEntries(FIELDS.map(field => [
          field, headers.find(h => (ALIASES[field] ?? [field]).includes(norm(h))) ?? '',
        ])))
      },
      error: err => setStatus(err.message),
    })
  }

  const upload = async () => {
    if (!file) return
    setBusy(true)
    const used = new Set(Object.values(mapping))
    const rows = file.rows.map(r => ({
      sources: list,
      ...Object.fromEntries(FIELDS.map(f => [f, mapping[f] ? r[mapping[f]] : ''])),
      // Unmapped columns are stored privately and never filtered or shown.
      extra: Object.fromEntries(file.headers.filter(h => !used.has(h)).map(h => [h, r[h]])),
    }))
    let imported = 0, skipped = 0
    try {
      for (let i = 0; i < rows.length; i += BATCH) {
        const res = await api<{ imported: number; skipped: number }>('admin?action=import', { rows: rows.slice(i, i + BATCH) })
        imported += res.imported
        skipped += res.skipped
        setStatus(`Imported ${imported} of ${rows.length}…`)
      }
      setStatus(`Done: ${imported} saved, ${skipped} duplicates or empty rows skipped.`)
      setFile(null)
    } catch (e) {
      setStatus(`Stopped after ${imported} rows: ${(e as Error).message}. Re-uploading is safe.`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="page-header"><h1>Import Data</h1><p>Adds to the master database. The same student (name with phone or email) is updated, not duplicated.</p></div>
      <div className="card">
        <input type="file" accept=".csv" onChange={e => choose(e.target.files?.[0])} />
        {status && <div className="alert alert-info">{status}</div>}
        {file && (
          <>
            <p className="form-hint">{file.name}: {file.rows.length} rows. Match your columns below.</p>
            <div className="form-grid">
              {FIELDS.map(f => (
                <label className="form-group" key={f}>
                  <span className="form-label">{label(f)}</span>
                  <select className="form-select" value={mapping[f]} onChange={e => setMapping({ ...mapping, [f]: e.target.value })}>
                    <option value="">— not in file —</option>
                    {file.headers.map(h => <option key={h} value={h}>{h}</option>)}
                  </select>
                  <span className="form-hint">e.g. {file.rows[0]?.[mapping[f]] || '—'}</span>
                </label>
              ))}
            </div>
            <label className="form-group">
              <span className="form-label">Student list these belong to</span>
              <input className="form-input" placeholder="glauniversity" value={list} onChange={e => setList(e.target.value)} />
              <span className="form-hint">Only partners given this list can see them. Blank = admins only.</span>
            </label>
            <p className="form-hint">Multiple interests in one cell: separate with commas or semicolons. Check that no personal detail is mapped to a filter field.</p>
            <button className="btn btn-primary" disabled={busy} onClick={upload}>{busy ? 'Uploading…' : 'Import'}</button>
          </>
        )}
      </div>
    </div>
  )
}
