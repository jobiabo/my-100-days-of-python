import { NavLink } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { useAuth } from '../features/auth/AuthContext';
import { PDLLogo } from '../components/PDLLogo';

const NAV: { to: string; label: string; icon: IconName; end?: boolean }[] = [
  { to: '/', label: 'Home', icon: 'home', end: true },
  { to: '/discover', label: 'Discover', icon: 'search' },
  { to: '/my-library', label: 'My Library', icon: 'book' },
  { to: '/offline-downloads', label: 'Downloads', icon: 'cloud-off' },
  { to: '/library', label: 'Personal files', icon: 'file' },
  { to: '/history', label: 'History', icon: 'history' },
  { to: '/collections', label: 'Collections', icon: 'folder' },
  { to: '/favourites', label: 'Favourites', icon: 'heart' },
  { to: '/notes', label: 'Notes', icon: 'notes' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
];

/**
 * One component, three layouts (pure CSS): full sidebar on desktop, icon rail on tablet,
 * bottom navigation bar on mobile. The provisional mobile pattern is a UI-spec deferred decision.
 */
export function Sidebar() {
  const { user, status, offline } = useAuth();
  const initials = user?.fullName.trim().split(/\s+/).map(part => part[0]).slice(0,2).join('').toUpperCase();
  return (
    <aside className="sidebar glass glass--blur glass-panel">
      <div className="sidebar__brand">
        <PDLLogo />
        <span className="sidebar__name">
          <strong>PDL</strong>
          <span className="muted">Personal Digital Library</span>
        </span>
      </div>

      <div className="sidebar__profile">
        <span className="sidebar__avatar" aria-hidden="true">
          {initials || 'You'}
        </span>
        <span className="sidebar__who">
          <strong>{user?.fullName || 'Local reader'}</strong>
          <span className="muted">{status === 'sessionEnded' ? 'Session ended' : user ? (offline ? 'Offline' : 'Signed in') : 'Not signed in'}</span>
        </span>
      </div>

      <nav aria-label="Primary" className="sidebar__nav">
        {NAV.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className="nav-link" title={item.label}>
            <Icon name={item.icon} />
            <span className="nav-link__label">{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
