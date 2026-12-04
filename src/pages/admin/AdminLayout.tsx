import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import Shell from '../../components/Shell'
import Overview from './Overview'
import Partners from './Partners'
import Requests from './Requests'
import Activity from './Activity'
import Import from './Import'

const TABS = [
  { path: 'overview', label: 'Overview', page: <Overview /> },
  { path: 'partners', label: 'Partners', page: <Partners /> },
  { path: 'requests', label: 'Data Requests', page: <Requests /> },
  { path: 'activity', label: 'Activity Log', page: <Activity /> },
  { path: 'import', label: 'Import Data', page: <Import /> },
]

export default function AdminLayout() {
  return (
    <Shell
      subtitle="Admin Panel"
      nav={TABS.map(t => (
        <NavLink key={t.path} to={`/admin/${t.path}`} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          {t.label}
        </NavLink>
      ))}
    >
      <Routes>
        {TABS.map(t => <Route key={t.path} path={t.path} element={t.page} />)}
        <Route path="*" element={<Navigate to="/admin/overview" replace />} />
      </Routes>
    </Shell>
  )
}
