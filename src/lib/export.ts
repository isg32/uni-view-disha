type Row = Record<string, unknown>

// Cells starting with = + - @ would run as formulas in Excel.
// Only CSV needs this (XLSX text is never evaluated); phone numbers are left as they are.
const cell = (v: unknown, csv: boolean) => {
  const s = Array.isArray(v) ? v.join('; ') : String(v ?? '')
  return csv && /^[=+\-@\t\r]/.test(s) && !/^\+?[\d\s-]+$/.test(s) ? `'${s}` : s
}

export async function downloadRows(rows: Row[], name: string, type: 'csv' | 'xlsx') {
  const XLSX = await import('xlsx') // large; loaded only when someone downloads
  const safe = rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, cell(v, type === 'csv')])))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(safe), 'Data')
  XLSX.writeFile(wb, `${name}.${type}`, { bookType: type })
}
