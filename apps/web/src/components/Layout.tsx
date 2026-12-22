import { useState, type ReactNode } from 'react';
import {
  Activity,
  Box,
  Cpu,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Settings,
  Wrench,
  X,
} from 'lucide-react';
import type { AuthUser } from '../lib/api.ts';
import { useNavigate, usePathname } from '../lib/router.ts';
import { HealthBar } from './HealthBar.tsx';

interface LayoutProps {
  user: AuthUser;
  onLogout: () => Promise<void>;
  children: ReactNode;
}

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  match: (pathname: string) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    to: '/',
    label: 'Overview',
    icon: LayoutDashboard,
    match: (p) => p === '/',
  },
  {
    to: '/deliveries/create',
    label: 'Buat OTP',
    icon: KeyRound,
    match: (p) => p === '/deliveries/create',
  },
  {
    to: '/deliveries/active',
    label: 'Delivery Aktif',
    icon: Activity,
    match: (p) => p === '/deliveries/active',
  },
  {
    to: '/deliveries',
    label: 'Riwayat Delivery',
    icon: History,
    match: (p) =>
      p === '/deliveries' ||
      (p.startsWith('/deliveries/') && p !== '/deliveries/create' && p !== '/deliveries/active'),
  },
];

const SYSTEM_ITEMS: NavItem[] = [
  {
    to: '/devices',
    label: 'Device & Kalibrasi',
    icon: Cpu,
    match: (p) => p === '/devices' || p.startsWith('/devices/'),
  },
  {
    to: '/component-testing',
    label: 'Component Testing',
    icon: Wrench,
    match: (p) => p === '/component-testing',
  },
  {
    to: '/whatsapp',
    label: 'Status WhatsApp',
    icon: MessageCircle,
    match: (p) => p === '/whatsapp',
  },
  {
    to: '/settings',
    label: 'Pengaturan',
    icon: Settings,
    match: (p) => p === '/settings',
  },
];

export function Layout({ user, onLogout, children }: LayoutProps) {
  const pathname = usePathname();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  }

  function renderLinks(items: NavItem[]) {
    return items.map((item) => {
      const Icon = item.icon;
      const active = item.match(pathname);
      return (
        <a
          key={item.to}
          href={item.to}
          className={`nav-link${active ? ' active' : ''}`}
          aria-current={active ? 'page' : undefined}
          onClick={(e) => {
            e.preventDefault();
            navigate(item.to);
            setMenuOpen(false);
          }}
        >
          <Icon size={17} aria-hidden="true" />
          <span>{item.label}</span>
        </a>
      );
    });
  }

  return (
    <div className="app-shell">
      <div className="mobile-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
          <Box size={20} aria-hidden="true" />
          <span>Smart Package Box</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label={menuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>

      <div
        className={`sidebar-backdrop${menuOpen ? ' open' : ''}`}
        aria-hidden="true"
        onClick={() => setMenuOpen(false)}
      />

      <aside className={`sidebar${menuOpen ? ' open' : ''}`} aria-label="Navigasi utama">
        <div className="sidebar-brand">
          <div className="sidebar-brand-icon" aria-hidden="true">
            <Box size={19} />
          </div>
          <div>
            <div className="sidebar-brand-title">Smart Package Box</div>
            <div className="sidebar-brand-sub">Owner Console · Phase 5</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          <div className="sidebar-section-label">Operasional</div>
          {renderLinks(NAV_ITEMS)}
          <div className="sidebar-section-label">Sistem</div>
          {renderLinks(SYSTEM_ITEMS)}
        </nav>

        <div className="sidebar-footer">
          <div className="user-chip">
            <div style={{ minWidth: 0 }}>
              <div className="user-email" title={user.email}>
                {user.email}
              </div>
              <div className="user-role">{user.role}</div>
            </div>
          </div>
          <button
            type="button"
            className="btn-sidebar-logout"
            disabled={loggingOut}
            onClick={() => void handleLogout()}
          >
            <LogOut size={15} aria-hidden="true" />
            <span>{loggingOut ? 'Keluar…' : 'Logout'}</span>
          </button>
        </div>
      </aside>

      <div className="main-area">
        <HealthBar />
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
