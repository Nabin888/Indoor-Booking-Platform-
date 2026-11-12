'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { session } from '@/lib/client';
import { Icon, Logo, type IconName } from './icons';
import { usePos, type Role } from './providers';

const NAV: { href: string; label: string; icon: IconName; min: Role }[] = [
  { href: '/', label: 'Overview', icon: 'grid', min: 'CASHIER' },
  { href: '/calendar', label: 'Booking Calendar', icon: 'calendar', min: 'CASHIER' },
  { href: '/bookings', label: 'All Bookings', icon: 'list', min: 'CASHIER' },
  { href: '/pos', label: 'Walk-in POS', icon: 'cart', min: 'CASHIER' },
  { href: '/payments', label: 'Billing & Payments', icon: 'card', min: 'CASHIER' },
  { href: '/courts', label: 'Courts & Pricing', icon: 'court', min: 'CASHIER' },
  { href: '/offers', label: 'Offers', icon: 'tag', min: 'CASHIER' },
  { href: '/customers', label: 'Customers', icon: 'users', min: 'CASHIER' },
  { href: '/staff', label: 'Staff', icon: 'user', min: 'OWNER' },
  { href: '/reports', label: 'Reports', icon: 'bars', min: 'MANAGER' },
  { href: '/settings', label: 'Settings', icon: 'gear', min: 'CASHIER' },
];
const ROLE = { OWNER: 'Turf Owner', MANAGER: 'Venue Manager', CASHIER: 'Cashier' } as const;
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

export function Thumb({ image, className }: { image?: string; className?: string }) {
  return image?.startsWith('https://') ? (
    <img src={image} alt="" className={className} />
  ) : (
    <span className={['pitch', className].filter(Boolean).join(' ')} aria-hidden />
  );
}

export function Shell({ children, attention = 0 }: { children: ReactNode; attention?: number }) {
  const { me, venue, venues, setVenue, can, live } = usePos();
  const pathname = usePathname();
  const router = useRouter();
  const [menu, setMenu] = useState<'venue' | 'user' | null>(null);
  const [search, setSearch] = useState('');
  return (
    <div className="shell">
      <nav className="rail" aria-label="Owner workspace">
        <Link href="/" className="logo">
          <Logo />
          Kheldim
        </Link>
        <div className="rail-label">OWNER WORKSPACE</div>
        <div className="nav">
          {NAV.filter((n) => can(n.min)).map((n) => {
            const active = n.href === '/' ? pathname === '/' : pathname.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={active ? 'active' : undefined}
                aria-current={active ? 'page' : undefined}
              >
                <Icon name={n.icon} size={22} />
                {n.label}
              </Link>
            );
          })}
        </div>
        <Link href="/settings" className="rail-user">
          <span className="avatar">{initials(me.name)}</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <strong style={{ display: 'block', fontWeight: 600 }}>{me.name}</strong>
            <span className="small" style={{ color: 'var(--rail-muted)' }}>
              {ROLE[venue.role]}
            </span>
          </span>
          <Icon name="right" size={18} />
        </Link>
      </nav>
      <div className="main">
        <header className="topbar no-print">
          <div style={{ position: 'relative' }}>
            <button
              className="venue-pill"
              aria-haspopup="listbox"
              aria-expanded={menu === 'venue'}
              onClick={() => setMenu(menu === 'venue' ? null : 'venue')}
            >
              <Thumb image={venue.image} />
              <span>{venue.name}</span>
              <Icon name="down" size={18} />
            </button>
            {menu === 'venue' && (
              <div
                className="card"
                role="listbox"
                style={{
                  position: 'absolute',
                  top: 52,
                  left: 0,
                  minWidth: 280,
                  padding: 6,
                  zIndex: 30,
                }}
              >
                {venues.map((v) => (
                  <button
                    key={v.id}
                    role="option"
                    aria-selected={v.id === venue.id}
                    className="btn btn-ghost"
                    style={{ width: '100%', justifyContent: 'flex-start', height: 46 }}
                    onClick={() => {
                      setVenue(v.id);
                      setMenu(null);
                    }}
                  >
                    <Thumb image={v.image} className="mini" />
                    <span style={{ textAlign: 'left' }}>
                      {v.name}
                      <span className="small muted" style={{ display: 'block', fontWeight: 400 }}>
                        {v.city} · {ROLE[v.role]}
                        {v.status !== 'APPROVED' ? ' · not live yet' : ''}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <form
            className="search"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              if (search.trim())
                router.push(`/bookings?search=${encodeURIComponent(search.trim())}`);
            }}
          >
            <Icon name="search" size={18} />
            <input
              placeholder="Search bookings, customers..."
              aria-label="Search bookings and customers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </form>
          <span
            className={`live-badge ${live ? 'on' : ''}`}
            title={
              live
                ? 'Bookings update instantly from the app and other counters'
                : 'Reconnecting… pages still refresh every minute'
            }
          >
            <span className="live-dot" aria-hidden />
            {live ? 'Live' : 'Offline'}
          </span>
          <Link
            href="/#attention"
            className="icon-btn"
            aria-label={attention ? `${attention} items need attention` : 'Notifications'}
          >
            <Icon name="bell" size={22} />
            {attention > 0 && <span className="dot" />}
          </Link>
          <div style={{ position: 'relative' }}>
            <button
              className="icon-btn"
              style={{ background: 'var(--neutral-bg)' }}
              aria-label="Account menu"
              aria-expanded={menu === 'user'}
              onClick={() => setMenu(menu === 'user' ? null : 'user')}
            >
              <Icon name="user" size={20} />
            </button>
            {menu === 'user' && (
              <div
                className="card"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 48,
                  width: 220,
                  padding: 6,
                  zIndex: 30,
                }}
              >
                <div style={{ padding: '8px 10px' }}>
                  <strong>{me.name}</strong>
                  <div className="small muted num">{me.phone}</div>
                </div>
                <button
                  className="btn btn-ghost"
                  style={{ width: '100%', justifyContent: 'flex-start' }}
                  onClick={async () => {
                    await session('logout').catch(() => undefined);
                    window.location.assign('/login');
                  }}
                >
                  <Icon name="logout" size={18} />
                  Sign out
                </button>
              </div>
            )}
          </div>
        </header>
        <main className="content" onClick={() => menu && setMenu(null)}>
          {children}
        </main>
      </div>
    </div>
  );
}
