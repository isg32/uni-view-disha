// One-off migration of the old Google Sheets export (one tab per university) into the master database.
// Usage: npm run import:sheets -- "<file.xlsx>" [--write]   (without --write it only reports)
import * as fs from 'node:fs'
import * as XLSX from 'xlsx/xlsx.mjs'
import { importStudents } from '../.test-build/server/admin.js'

XLSX.set_fs(fs)
const [file, flag] = process.argv.slice(2)
const wb = XLSX.readFile(file)

const COLUMNS = {
  name: ['student', 'studentname'], phone: ['phone', 'mobileno'], class: ['class'], city: ['city'], state: ['state'],
  school: ['school', 'schoolname'], interests: ['interested', 'interestedfileds', 'interest'],
}
const clean = v => String(v ?? '').trim().replace(/\s+/g, ' ')
const title = s => s.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_, a, b) => a + b.toUpperCase())
// Interests were typed free-hand. Only these categories become filter values (partner-visible);
// the original text is kept privately.
const CATEGORIES = [
  ['Engineering', /engin/], ['Management', /ma?na?gement/], ['Pharmacy', /pharm/], ['Law', /\blaw|law(?=defence)|pharmacylaw/],
  ['Agriculture', /agri|aricult/], ['Architecture and Planning', /archit/], ['Defence', /defen/],
  ['Pre-Medical', /pre.?medical/], ['Medical', /(?<!pre.?)medical/], ['JEE', /\bjee\b/], ['NEET', /\bneet\b/],
  ['Civil Services', /civil serv/], ['PCMB', /\bpcmb\b/], ['PCM', /\bpcm\b/],
]
const STREAM = w => (w.startsWith('sc') ? 'Science' : w.startsWith('com') ? 'Commerce' : 'Humanities/Arts')

function interests(raw) {
  const found = new Set()
  // "Graducation(Science)", "Grdaution(Commerce)", "GRADUATION (HUMANITIES/ARTS)" ...
  let rest = clean(raw).toLowerCase().replace(/gr[a-z]{4,}[\s(9]*(sci?[a-z]*|com[a-z]*|hum[a-z]*)[\s/()}]*(arts?)?\)?/g, (_, word) => {
    found.add(`Graduation (${STREAM(word)})`)
    return ' '
  })
  for (const [label, re] of CATEGORIES) if (re.test(rest)) found.add(label)
  if (!found.size) {
    if (/commerce/.test(rest)) found.add(/without/.test(rest) ? 'Commerce Without Maths' : /with m/.test(rest) ? 'Commerce With Maths' : 'Commerce')
    else if (/science/.test(rest)) found.add('Science')
  }
  return found
}

const students = new Map()
let read = 0
for (const sheet of wb.SheetNames) {
  const [head = [], ...rows] = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: '', blankrows: false })
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([field, names]) =>
    [field, head.findIndex(h => names.includes(String(h).toLowerCase().replace(/[^a-z]/g, '')))]))
  if (rows.length && Object.values(at).includes(-1)) throw new Error(`Unrecognised columns in tab ${sheet}`)
  for (const row of rows) {
    read++
    const name = clean(row[at.name])
    const phone = clean(row[at.phone])
    const digits = phone.replace(/\D/g, '').slice(-10)
    const key = `${digits}|${name.toLowerCase()}` // same identity as the server's dedup key
    const s = students.get(key) ?? { name, phone, class: '', city: '', state: '', interests: new Set(), school: '', sources: new Set(), raw: new Set() }
    s.class ||= clean(row[at.class])
    s.city ||= title(clean(row[at.city]))
    s.state ||= title(clean(row[at.state]))
    s.school ||= clean(row[at.school])
    if (clean(row[at.interests])) s.raw.add(clean(row[at.interests]))
    for (const part of String(row[at.interests]).split(/[,;]/)) for (const i of interests(part)) s.interests.add(i)
    s.sources.add(sheet)
    students.set(key, s)
  }
}

// Some "City" cells hold a whole address. Keep it private and use only a recognised city name from it.
const looksLikeAddress = c => /[\d,@]/.test(c) || c.length > 25
const tallyCity = new Map()
for (const s of students.values()) if (s.city && !looksLikeAddress(s.city)) tallyCity.set(s.city, (tallyCity.get(s.city) ?? 0) + 1)
const known = [...tallyCity].filter(([c, n]) => n >= 10 && c.length > 3).map(([c]) => c).sort((a, b) => b.length - a.length)
let moved = 0
for (const s of students.values()) {
  if (!looksLikeAddress(s.city)) continue
  s.address = s.city
  s.city = known.find(c => new RegExp(`\\b${c}\\b`, 'i').test(s.address)) ?? ''
  moved++
}
console.log('addresses moved out of City:', moved)

const out = [...students.values()].map(({ school, sources, raw, interests, ...s }) => ({
  ...s, interests: [...interests].join(';'), sources: [...sources],
  extra: { school, source_sheets: [...sources], interest_raw: [...raw] }, // private: never filtered or shown to partners
}))
const tally = values => Object.entries(values.reduce((m, v) => ({ ...m, [v]: (m[v] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])
const tokens = tally(out.flatMap(s => s.interests.split(';').filter(Boolean)))
console.log(`rows read ${read}, unique students ${out.length}`)
console.log('states', JSON.stringify(tally(out.map(s => s.state))))
console.log('cities', tally(out.map(s => s.city)).length, '| interests', tokens.length, JSON.stringify(tokens))
console.log('rare city values', JSON.stringify(tally(out.map(s => s.city)).filter(([, n]) => n < 3).map(([c]) => c)))
// Partners see these fields, so nothing that looks like contact details may be in them.
const leaks = out.filter(s => /\d{6}|@/.test([s.city, s.state, s.class, s.interests].join(' '))).length
console.log('filter values that look like contact details:', leaks)

if (flag === '--write') {
  if (leaks) throw new Error('Fix the values above before importing')
  let saved = 0
  for (let i = 0; i < out.length; i += 1000) saved += (await importStudents(out.slice(i, i + 1000))).imported
  console.log('saved', saved)
}
process.exit(0)
