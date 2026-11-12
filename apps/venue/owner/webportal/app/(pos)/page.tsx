'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { clock, compact, dayPill, dayTitle, money, nepalToday, timeRange } from '@/lib/format';
import { SourcesDonut, WeekChart } from '@/components/charts';
import { useDashboard } from '@/components/frame';
import { Icon, type IconName } from '@/components/icons';
import { Thumb } from '@/components/shell';
import { usePos } from '@/components/providers';
import { Button, Dialog, Empty, Failed, PayPill, Segment } from '@/components/ui';
import { BookingTable } from '@/components/booking-table';
import { CHANNEL } from '@/lib/format';

type Kpi = {
  label: string;
  value: string;
  icon: IconName;
  tile: string;
  color: string;
  href: string;
};

export default function Overview() {
  const router = useRouter();
  const { venue } = usePos();
  const [date, setDate] = useState(nepalToday());
  const [metric, setMetric] = useState<'bookings' | 'revenue'>('bookings');
  const [tab, setTab] = useState<'all' | 'upcoming' | 'completed'>('all');
  const [invoice, setInvoice] = useState(false);
  const dash = useDashboard(date);
  const d = dash.data;
  const isToday = date === nepalToday();
  const kpis: Kpi[] = d
    ? [
        {
          label: isToday ? "Today's Bookings" : 'Bookings',
          value: String(d.kpis.todaysBookings),
          icon: 'calendarDay',
          tile: 'var(--tile-green)',
          color: '#16a34a',
          href: `/bookings?date=${date}`,
        },
        {
          label: 'Completed',
          value: String(d.kpis.completed),
          icon: 'checkCircle',
          tile: 'var(--tile-green)',
          color: '#16a34a',
          href: `/bookings?date=${date}&state=COMPLETED`,
        },
        {
          label: isToday ? 'Remaining Today' : 'Remaining',
          value: String(d.kpis.remaining),
          icon: 'clock',
          tile: 'var(--tile-amber)',
          color: '#f59e0b',
          href: `/bookings?date=${date}&state=UPCOMING`,
        },
        {
          label: 'Available Court-hours',
          value: String(d.kpis.availableCourtHours),
          icon: 'calendar',
          tile: 'var(--tile-blue)',
          color: '#3b82f6',
          href: `/calendar?date=${date}`,
        },
        {
          label: isToday ? 'Collected Today' : 'Collected',
          value: money(d.kpis.collectedToday),
          icon: 'wallet',
          tile: 'var(--tile-green)',
          color: '#16a34a',
          href: `/payments?from=${date}&to=${date}`,
        },
        {
          label: 'Outstanding',
          value: money(d.kpis.outstanding),
          icon: 'file',
          tile: 'var(--tile-red)',
          color: '#ef4444',
          href: `/bookings?date=${date}`,
        },
        {
          label: 'Occupancy',
          value: d.kpis.occupancy === null ? '—' : `${Math.round(d.kpis.occupancy * 100)}%`,
          icon: 'bars',
          tile: 'var(--tile-violet)',
          color: '#7c3aed',
          href: '/reports',
        },
        {
          label: 'Live Courts',
          value: `${d.kpis.liveCourts} / ${d.kpis.totalCourts}`,
          icon: 'courtLive',
          tile: 'var(--tile-teal)',
          color: '#0f9d76',
          href: `/calendar?date=${date}`,
        },
      ]
    : [];
  const rows = (d?.bookings ?? []).filter((b) =>
    tab === 'all' ? true : tab === 'completed' ? b.state === 'COMPLETED' : b.state !== 'COMPLETED',
  );
  return (
    <>
      <div className="head">
        <div>
          <h1>Arena overview</h1>
          <p>
            {dayTitle(date)} · {isToday ? 'Here’s your day at a glance.' : 'Viewing this day.'}
          </p>
        </div>
        <div className="row">
          <label className="pill-btn" style={{ position: 'relative' }}>
            <Icon name="calendar" size={20} />
            <span>{dayPill(date)}</span>
            <Icon name="down" size={18} />
            <input
              type="date"
              aria-label="Choose a day"
              value={date}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}
            />
          </label>
          <Button
            variant="primary"
            size="lg"
            icon="plus"
            onClick={() => router.push(`/pos?date=${date}`)}
          >
            New Booking
          </Button>
        </div>
      </div>
      {venue.status !== 'APPROVED' && (
        <div className="alert warn" style={{ marginBottom: 16 }}>
          This venue is not live yet ({venue.status.toLowerCase().replace('_', ' ')}). Players
          cannot book it until Kheldim approves it.
        </div>
      )}
      {dash.error && !d ? (
        <div className="card">
          <Failed error={dash.error} retry={() => dash.refetch()} />
        </div>
      ) : !d ? (
        <div className="kpis">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="card kpi">
              <div className="skeleton" style={{ width: '100%', height: 56 }} />
            </div>
          ))}
        </div>
      ) : (
        <div
          className="stack"
          style={{ opacity: dash.isFetching && dash.isPlaceholderData ? 0.6 : 1 }}
        >
          <div className="kpis">
            {kpis.map((k) => (
              <Link key={k.label} href={k.href} className="card kpi">
                <span className="tile" style={{ background: k.tile, color: k.color }}>
                  <Icon name={k.icon} size={28} />
                </span>
                <span>
                  <span className="label">{k.label}</span>
                  <span className="value num" style={{ display: 'block' }}>
                    {k.value}
                  </span>
                </span>
                <span className="chev">
                  <Icon name="right" size={20} />
                </span>
              </Link>
            ))}
          </div>

          <div className="grid-main">
            <section className="card">
              <div className="spread" style={{ padding: '18px 20px 0' }}>
                <h2 className="card-title">Bookings this week</h2>
                <Segment
                  label="Chart measure"
                  value={metric}
                  onChange={setMetric}
                  items={[
                    { value: 'bookings', label: 'Bookings' },
                    { value: 'revenue', label: 'Revenue' },
                  ]}
                />
              </div>
              <div style={{ padding: '6px 14px 10px' }}>
                <WeekChart
                  data={d.week.map((w) => ({
                    date: w.date,
                    value: metric === 'bookings' ? w.bookings : w.revenue,
                  }))}
                  highlight={date}
                  format={(v) => (metric === 'bookings' ? String(v) : compact(v / 100))}
                  axis={(v) => (metric === 'bookings' ? String(v) : compact(v / 100))}
                />
              </div>
            </section>
            <section className="card">
              <div style={{ padding: '18px 20px 0' }}>
                <h2 className="card-title">Booking sources</h2>
              </div>
              <div style={{ padding: '14px 22px 22px' }}>
                {d.kpis.todaysBookings ? (
                  <SourcesDonut
                    items={d.sources.map((s) => ({ label: CHANNEL[s.channel], value: s.count }))}
                  />
                ) : (
                  <Empty title="No bookings yet">Sources appear as bookings come in.</Empty>
                )}
              </div>
            </section>
          </div>

          <section className="card">
            <div style={{ padding: '18px 20px 6px' }}>
              <h2 className="card-title">Live court status</h2>
            </div>
            <div className="grid-3" style={{ padding: '8px 20px 20px' }}>
              {d.courts.length ? (
                d.courts.map((c) => (
                  <div key={c.courtId} className="court-card">
                    <Thumb image={venue.image} className="pitch-img" />
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 17, display: 'block' }}>{c.name}</strong>
                      <span className="muted">{c.format}</span>
                    </div>
                    <div
                      className="stack"
                      style={{ gap: 4, marginLeft: 'auto', alignItems: 'flex-start' }}
                    >
                      {c.status === 'IN_PLAY' && c.current ? (
                        <>
                          <span className="pill ok round">In play</span>
                          <span className="small muted">
                            {timeRange(c.current.startsAt, c.current.endsAt)}
                          </span>
                        </>
                      ) : c.status === 'NEXT' && c.next ? (
                        <span className="pill info round">Next at {clock(c.next.startsAt)}</span>
                      ) : (
                        <span className="pill ok round" style={{ background: '#e2f5ea' }}>
                          Available
                        </span>
                      )}
                    </div>
                    {c.status === 'AVAILABLE' && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() =>
                          router.push(`/pos?date=${date}&court=${encodeURIComponent(c.courtId)}`)
                        }
                      >
                        Book slot
                      </Button>
                    )}
                    <Link
                      href={`/calendar?date=${date}`}
                      aria-label={`Open ${c.name} in the calendar`}
                      className="muted"
                    >
                      <Icon name="right" size={20} />
                    </Link>
                  </div>
                ))
              ) : (
                <Empty title="No active courts">
                  Add or reactivate courts under Courts & Pricing.
                </Empty>
              )}
            </div>
          </section>

          <div className="grid-main">
            <section className="card">
              <div className="spread" style={{ padding: '18px 20px 12px' }}>
                <h2 className="card-title">{isToday ? 'Today’s bookings' : 'Bookings'}</h2>
                <div className="row">
                  <Segment
                    label="Filter bookings"
                    value={tab}
                    onChange={setTab}
                    items={[
                      { value: 'all', label: 'All' },
                      { value: 'upcoming', label: 'Upcoming' },
                      { value: 'completed', label: 'Completed' },
                    ]}
                  />
                  <Link
                    href={`/bookings?date=${date}`}
                    className="row"
                    style={{ color: 'var(--green-mid)', fontWeight: 650, gap: 4 }}
                  >
                    See all <Icon name="arrow" size={18} />
                  </Link>
                </div>
              </div>
              <BookingTable rows={rows.slice(0, 8)} />
            </section>
            <section className="card" id="attention">
              <div className="row" style={{ padding: '18px 20px 6px', gap: 10 }}>
                <span style={{ color: '#ef4444', display: 'grid' }}>
                  <Icon name="alert" size={22} />
                </span>
                <h2 className="card-title">Needs attention</h2>
              </div>
              <div className="stack" style={{ gap: 10, padding: '6px 20px 20px' }}>
                <Attention
                  icon="bars"
                  tile="var(--tile-red)"
                  color="#ef4444"
                  title={`${d.attention.balances.count} balance${d.attention.balances.count === 1 ? '' : 's'} to collect`}
                  detail={`Total: ${money(d.attention.balances.total)}`}
                  href={`/bookings?date=${date}`}
                />
                <Attention
                  icon="clock"
                  tile="var(--tile-amber)"
                  color="#f59e0b"
                  title={`${d.attention.awaiting.count} booking${d.attention.awaiting.count === 1 ? '' : 's'} awaiting confirmation`}
                  detail={
                    d.attention.awaiting.first
                      ? `${d.attention.awaiting.first.courtName} · ${timeRange(d.attention.awaiting.first.startsAt, d.attention.awaiting.first.endsAt)}`
                      : 'Online payments still in progress'
                  }
                  href={
                    d.attention.awaiting.first
                      ? `/bookings/${d.attention.awaiting.first.id}`
                      : `/bookings?date=${date}&state=AWAITING_PAYMENT`
                  }
                />
                {d.attention.maintenance.length ? (
                  d.attention.maintenance
                    .slice(0, 2)
                    .map((m) => (
                      <Attention
                        key={m.court + m.startsAt}
                        icon="wrench"
                        tile="var(--tile-blue)"
                        color="#3b82f6"
                        title={`${m.court} ${m.reason.toLowerCase()} ${dayLabel(m.startsAt)}`}
                        detail={timeRange(m.startsAt, m.endsAt)}
                        href="/courts"
                      />
                    ))
                ) : (
                  <Attention
                    icon="wrench"
                    tile="var(--tile-blue)"
                    color="#3b82f6"
                    title="No maintenance scheduled"
                    detail="Block court time under Courts & Pricing"
                    href="/courts"
                  />
                )}
                <div className="grid-2" style={{ gap: 10, marginTop: 6 }}>
                  <Button
                    variant="primary"
                    size="lg"
                    icon="cart"
                    onClick={() => router.push('/pos')}
                  >
                    Walk-in POS
                  </Button>
                  <Button variant="outline" size="lg" icon="file" onClick={() => setInvoice(true)}>
                    Create invoice
                  </Button>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}
      {invoice && d && (
        <Dialog
          title="Create invoice"
          description="Choose a booking to open its printable invoice."
          onClose={() => setInvoice(false)}
          footer={
            <Button data-close onClick={() => setInvoice(false)}>
              Close
            </Button>
          }
        >
          {d.bookings.filter((b) => b.state !== 'AWAITING_PAYMENT').length ? (
            d.bookings
              .filter((b) => b.state !== 'AWAITING_PAYMENT')
              .map((b) => (
                <Link
                  key={b.id}
                  href={`/invoice/${b.id}`}
                  className="spread card"
                  style={{ padding: '10px 14px' }}
                >
                  <span>
                    <strong>{b.customerName}</strong>
                    <span className="small muted" style={{ display: 'block' }}>
                      {b.courtName} · {timeRange(b.startsAt, b.endsAt)}
                    </span>
                  </span>
                  <PayPill state={b.paymentState} />
                </Link>
              ))
          ) : (
            <Empty title="No confirmed bookings on this day" />
          )}
        </Dialog>
      )}
    </>
  );
}

const dayLabel = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date(iso)) ===
  nepalToday()
    ? 'today'
    : 'tomorrow';

function Attention({
  icon,
  tile,
  color,
  title,
  detail,
  href,
}: {
  icon: IconName;
  tile: string;
  color: string;
  title: string;
  detail: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="row"
      style={{
        gap: 14,
        flexWrap: 'nowrap',
        padding: '6px 0',
        borderBottom: '1px solid var(--border)',
      }}
    >
      <span className="tile" style={{ width: 44, height: 44, background: tile, color }}>
        <Icon name={icon} size={22} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <strong style={{ fontWeight: 600, display: 'block' }}>{title}</strong>
        <span className="small muted">{detail}</span>
      </span>
      <Icon name="right" size={18} />
    </Link>
  );
}
