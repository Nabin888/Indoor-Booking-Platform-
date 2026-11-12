'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { session } from '@/lib/client';
import { LABELS, NAV } from '@/lib/nav';
import { Icon } from './icons';
import { usePortal } from './providers';

const ROLE = {
  SUPER_ADMIN: 'Super Admin',
  PLATFORM_MANAGER: 'Platform Manager',
  SPECIALIST_ADMIN: 'Specialist',
} as const;
function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Preference only. */
  }
}

export function Shell({ children }: { children: ReactNode }) {
  const { admin, can } = usePortal();
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark' | null>(null);
  const [search, setSearch] = useState('');
  useEffect(() => {
    setCollapsed(read('kheldim.admin.sidebar') === 'collapsed');
    const saved = read('kheldim.admin.theme');
    if (saved === 'light' || saved === 'dark') setTheme(saved);
  }, []);
  useEffect(() => setMobileOpen(false), [pathname]);
  function toggleTheme() {
    const current =
      theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = current === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    write('kheldim.admin.theme', next);
  }
  function submitSearch() {
    const q = search.trim();
    if (!q) return;
    // Booking codes, phone numbers and names each have one natural home.
    if (/^khl-/i.test(q) && can('bookings.view'))
      router.push(`/bookings?q=${encodeURIComponent(q)}`);
    else if (/^[+\d][\d\s-]{5,}$/.test(q) && can('users.view'))
      router.push(`/users?q=${encodeURIComponent(q.replace(/\s|-/g, ''))}`);
    else if (can('venues.view')) router.push(`/venues?q=${encodeURIComponent(q)}`);
    else if (can('users.view')) router.push(`/users?q=${encodeURIComponent(q)}`);
    setSearch('');
  }
  const parts = pathname.split('/').filter(Boolean);
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => can(i.permission)) })).filter(
    (g) => g.items.length,
  );
  const searchable = can('bookings.view') || can('users.view') || can('venues.view');
  return (
    <div
      className={['shell', collapsed && 'collapsed', mobileOpen && 'mobile-open']
        .filter(Boolean)
        .join(' ')}
    >
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <span className="brand-mark">K</span>
          <span className="brand-name">Kheldim Admin</span>
        </div>
        {groups.map((group) => (
          <div key={group.group}>
            <div className="nav-group">{group.group}</div>
            {group.items.map((item) => {
              const active =
                item.href === '/'
                  ? pathname === '/'
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={['nav-link', active && 'active'].filter(Boolean).join(' ')}
                  aria-current={active ? 'page' : undefined}
                  title={collapsed ? item.label : undefined}
                >
                  <Icon name={item.icon} />
                  <span className="nav-label">{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
        <div style={{ marginTop: 'auto', paddingTop: 16 }}>
          <Link href="/account" className="nav-link" title={collapsed ? 'My account' : undefined}>
            <Icon name="lock" />
            <span className="nav-label">
              {admin.name}
              <br />
              <span className="small" style={{ color: '#8792a8' }}>
                {ROLE[admin.role]}
              </span>
            </span>
          </Link>
        </div>
      </nav>
      <div className="main">
        <header className="topbar">
          <button
            className="btn btn-ghost icon-btn"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => {
              if (matchMedia('(max-width: 860px)').matches) return setMobileOpen((v) => !v);
              setCollapsed((v) => {
                write('kheldim.admin.sidebar', v ? 'expanded' : 'collapsed');
                return !v;
              });
            }}
          >
            <Icon name="menu" />
          </button>
          <nav className="crumbs" aria-label="Breadcrumb">
            <Link href="/">Kheldim</Link>
            {parts.length === 0 ? (
              <>
                <Icon name="chevron" size={12} />
                <strong>Overview</strong>
              </>
            ) : (
              parts.map((part, i) => (
                <span key={i} className="row" style={{ gap: 6 }}>
                  <Icon name="chevron" size={12} />
                  {i === parts.length - 1 ? (
                    <strong>
                      {LABELS[part] ??
                        (part.length > 18 ? `${part.slice(0, 8)}…` : decodeURIComponent(part))}
                    </strong>
                  ) : (
                    <Link href={`/${parts.slice(0, i + 1).join('/')}`}>{LABELS[part] ?? part}</Link>
                  )}
                </span>
              ))
            )}
          </nav>
          <div className="row" style={{ marginLeft: 'auto', flexWrap: 'nowrap' }}>
            {searchable && (
              <form
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitSearch();
                }}
                style={{ position: 'relative' }}
              >
                <span style={{ position: 'absolute', left: 10, top: 9, color: 'var(--muted)' }}>
                  <Icon name="search" size={16} />
                </span>
                <input
                  className="input"
                  style={{ paddingLeft: 32, height: 34, width: 'min(260px, 46vw)' }}
                  placeholder="Booking code, phone or venue"
                  aria-label="Search bookings, customers or venues"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </form>
            )}
            <button
              className="btn btn-ghost icon-btn"
              aria-label="Toggle colour theme"
              onClick={toggleTheme}
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
            </button>
            <button
              className="btn btn-ghost icon-btn"
              aria-label="Sign out"
              onClick={async () => {
                await session('logout').catch(() => undefined);
                window.location.assign('/login');
              }}
            >
              <Icon name="logout" />
            </button>
          </div>
        </header>
        <main className="content" id="main">
          {children}
        </main>
      </div>
    </div>
  );
}
