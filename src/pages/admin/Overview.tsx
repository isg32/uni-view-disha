import { useState } from 'react'
import Segments from '../../components/Segments'
import type { Filters } from '../../../shared/types'

export default function Overview() {
  const [filters, setFilters] = useState<Filters>({})
  return (
    <div>
      <div className="page-header">
        <h1>Database Overview</h1>
        <p>Counts only, no student details. Safe to show to prospective clients.</p>
      </div>
      <Segments endpoint="admin" filters={filters} onChange={setFilters} />
    </div>
  )
}
