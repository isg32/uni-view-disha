// One-off: creates a Trial partner record for every non-admin Clerk login that has none.
// Usage: node --env-file=.env.local scripts/import-clerk-partners.mjs
import pg from 'pg'

const res = await fetch('https://api.clerk.com/v1/users?limit=500&order_by=%2Bcreated_at', {
  headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` },
})
if (!res.ok) throw new Error(`Clerk ${res.status}`)
const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
await db.connect()
let next = (await db.query('SELECT count(*)::int AS n FROM partners')).rows[0].n
let added = 0
for (const u of await res.json()) {
  if (u.public_metadata.role === 'admin' || !u.username || u.username.startsWith('e2e')) continue
  if ((await db.query('SELECT 1 FROM partners WHERE clerk_user_id=$1', [u.id])).rowCount) continue
  const organisation = u.username.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ')
  await db.query('INSERT INTO partners (partner_code, clerk_user_id, username, organisation, sources) VALUES ($1,$2,$3,$4,$5)',
    [`DISHA-P${String(++next).padStart(3, '0')}`, u.id, u.username, organisation, u.public_metadata.universitySlug ? [u.public_metadata.universitySlug.toLowerCase()] : []])
  added++
}
await db.end()
console.log(`Added ${added} partners.`)
