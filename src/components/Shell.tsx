import { type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useClerk, useUser } from '@clerk/clerk-react'

export default function Shell({ subtitle, nav, children }: { subtitle: string; nav?: ReactNode; children: ReactNode }) {
  const navigate = useNavigate()
  const { user } = useUser()
  const { signOut } = useClerk()
  const name = user?.fullName || user?.username || 'User'
  const initials = name.split(/[\s._-]+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-logo">
          <img src="/dishalogo.png" alt="Disha Logo" />
          <small>{subtitle}</small>
        </div>
        <nav className="sidebar-nav">{nav}</nav>
        <div className="sidebar-footer">
          <div className="user-chip">
            <div className="user-chip-avatar">{initials}</div>
            <div className="user-chip-info">
              <div className="user-chip-name">{name}</div>
              <div className="user-chip-role">{subtitle}</div>
            </div>
            <button className="btn-signout" title="Sign out" onClick={() => signOut(() => navigate('/login'))}>⎋</button>
          </div>
        </div>
      </aside>
      <main className="main-content">{children}</main>
    </div>
  )
}
