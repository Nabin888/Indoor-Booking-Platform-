'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, query } from '@/lib/client';
import { ago, compact, count, money, moneyCompact, percent, titleCase } from '@/lib/format';
import { BarList, ChartCard, ColumnChart, Donut, TrendChart } from '@/components/charts';
import { Icon } from '@/components/icons';
import { usePortal } from '@/components/providers';
import { defaultRange, RangePicker } from '@/components/range';
import { Card, deltaOf, Empty, ErrorState, PageHeader, Skeleton, Stat } from '@/components/ui';

type Period = {
  bookings: number;
  paidBookings: number;
  completedBookings: number;
  cancelledBookings: number;
  cancellationRate: number | null;
  gmv: number;
  commission: number | null;
  collectedOnline: number | null;
  refunds: number | null;
  abandonedPayments: number;
  offerRedemptions: number;
  offerDiscounts: number | null;
  newCustomers: number;
};
type Overview = {
  totals: {
    customers: number;
    venues: number;
    approvedVenues: number;
    pendingVenues: number;
    bookings: number;
    completedBookings: number;
  };
  activeUsers: { daily: number; weekly: number; monthly: number };
  current: Period;
  previous: Period;
  trends: {
    date: string;
    bookings: number;
    paidBookings: number;
    gmv: number;
    commission: number | null;
    newUsers: number;
    newVenues: number;
  }[];
  statuses: { status: string; count: number }[];
  topVenues: { venueId: string; name: string; gmv: number; bookings: number }[];
  campaigns: { sent: number; recipients: number; outcomes: Record<string, number> } | null;
  pending: {
    venues:
      | { id: string; name: string; city: string; status: string; submittedAt: string | null }[]
      | null;
    refunds: number | null;
    awaitingRefund: number | null;
    campaigns: { id: string; name: string; audienceSize: number | null }[] | null;
  };
  alerts: { level: 'critical' | 'warning' | 'info'; message: string; href: string }[];
  recentActivity:
    | {
        id: string;
        actorType: string;
        action: string;
        entityType: string | null;
        entityId: string;
        createdAt: string;
      }[]
    | null;
  financeVisible: boolean;
};
const GROUPS = [
  { label: 'Paid', statuses: ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'], color: 1 },
  { label: 'Awaiting payment', statuses: ['PAYMENT_PENDING'], color: 2 },
  {
    label: 'Cancelled or refunded',
    statuses: ['CANCELLED', 'REFUND_PENDING', 'REFUNDED'],
    color: 3,
  },
  { label: 'Expired holds', statuses: ['EXPIRED'], color: 4 },
] as const;

export default function OverviewPage() {
  const { can, admin } = usePortal();
  const [range, setRange] = useState(defaultRange);
  const overview = useQuery({
    queryKey: ['overview', range.from, range.to],
    queryFn: () => api<Overview>(`overview${query({ from: range.from, to: range.to })}`),
    placeholderData: (previous) => previous,
  });
  const data = overview.data;
  const c = data?.current;
  const p = data?.previous;
  return (
    <>
      <PageHeader
        title="Command center"
        description={`Good to see you, ${admin.name.split(' ')[0]}. Figures are live and in Nepal time.`}
      />
      <div className="spread" style={{ marginBottom: 16 }}>
        <RangePicker value={range} onChange={setRange} />
        {overview.isFetching && data && <span className="small muted">Updating…</span>}
      </div>
      {overview.error && !data ? (
        <Card>
          <ErrorState error={overview.error} retry={() => overview.refetch()} />
        </Card>
      ) : !data || !c || !p ? (
        <div className="grid-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="card stat">
              <Skeleton height={14} width="50%" />
              <Skeleton height={30} width="70%" />
            </div>
          ))}
        </div>
      ) : (
        <div
          className={['stack', overview.isFetching && 'refetching'].filter(Boolean).join(' ')}
          style={{ gap: 16 }}
        >
          {data.alerts.length > 0 && (
            <div className="stack" style={{ gap: 8 }}>
              {data.alerts.map((a) => (
                <div
                  key={a.message}
                  className={[
                    'alert',
                    a.level === 'critical' ? 'danger' : a.level === 'warning' ? 'warn' : '',
                  ].join(' ')}
                >
                  <Icon name={a.level === 'info' ? 'info' : 'alert'} size={16} />
                  <span style={{ flex: 1 }}>
                    <strong>
                      {a.level === 'critical'
                        ? 'Critical: '
                        : a.level === 'warning'
                          ? 'Warning: '
                          : ''}
                    </strong>
                    {a.message}
                  </span>
                  <Link href={a.href}>Review</Link>
                </div>
              ))}
            </div>
          )}
          <div className="grid-4">
            <Stat
              hero
              label="Gross booking value (GMV)"
              value={moneyCompact(c.gmv)}
              delta={deltaOf(c.gmv, p.gmv)}
              hint="Total of paid bookings, including what players pay at the venue. Not Kheldim revenue."
            />
            <Stat
              label="Paid bookings"
              value={count(c.paidBookings)}
              delta={deltaOf(c.paidBookings, p.paidBookings)}
              hint={`${count(c.bookings)} reservations started`}
            />
            {data.financeVisible ? (
              <Stat
                label="Kheldim commission"
                value={money(c.commission)}
                delta={deltaOf(c.commission, p.commission)}
                hint="Platform revenue, net of platform-funded discounts"
              />
            ) : (
              <Stat
                label="Completed games"
                value={count(c.completedBookings)}
                delta={deltaOf(c.completedBookings, p.completedBookings)}
              />
            )}
            {data.financeVisible ? (
              <Stat
                label="Collected online (eSewa)"
                value={money(c.collectedOnline)}
                delta={deltaOf(c.collectedOnline, p.collectedOnline)}
                hint={`Refunded ${money(c.refunds)}`}
              />
            ) : (
              <Stat
                label="New customers"
                value={count(c.newCustomers)}
                delta={deltaOf(c.newCustomers, p.newCustomers)}
              />
            )}
          </div>
          <div className="grid-4">
            <Stat
              label="Cancellation rate"
              value={percent(c.cancellationRate)}
              delta={deltaOf(c.cancellationRate, p.cancellationRate, false)}
              hint="Of reservations that were not left to expire"
            />
            <Stat
              label="Active players"
              value={count(data.activeUsers.monthly)}
              hint={`${count(data.activeUsers.daily)} today · ${count(data.activeUsers.weekly)} this week (sign-ins and app sessions)`}
            />
            <Stat
              label="Venues live"
              value={count(data.totals.approvedVenues)}
              hint={`${count(data.totals.pendingVenues)} waiting for review · ${count(data.totals.venues)} total`}
            />
            <Stat
              label="Abandoned payments"
              value={count(c.abandonedPayments)}
              delta={deltaOf(c.abandonedPayments, p.abandonedPayments, false)}
              hint={`${count(c.offerRedemptions)} offer redemptions`}
            />
          </div>
          <div className="grid-2">
            <ChartCard
              title="Gross booking value per day"
              subtitle="Paid bookings, by confirmation date"
              table={{
                head: ['Date', 'GMV'],
                rows: data.trends.map((t) => [t.date, money(t.gmv)]),
              }}
            >
              <TrendChart
                label="Gross booking value per day"
                emptyTitle="No paid bookings in this range"
                data={data.trends.map((t) => ({ date: t.date, value: t.gmv }))}
                format={(v) => money(v)}
                axisFormat={(v) => compact(v / 100)}
              />
            </ChartCard>
            <ChartCard
              title="Paid bookings per day"
              table={{
                head: ['Date', 'Paid bookings', 'Reservations started'],
                rows: data.trends.map((t) => [t.date, t.paidBookings, t.bookings]),
              }}
            >
              <ColumnChart
                label="Paid bookings per day"
                emptyTitle="No paid bookings in this range"
                data={data.trends.map((t) => ({ date: t.date, value: t.paidBookings }))}
                format={(v) => compact(v)}
                height={220}
              />
            </ChartCard>
          </div>
          <div className="grid-2">
            <ChartCard
              title="Reservations by outcome"
              subtitle="Reservations started in this range"
              table={{
                head: ['Outcome', 'Reservations'],
                rows: GROUPS.map((g) => [g.label, sum(data, g.statuses)]),
              }}
            >
              <Donut
                centerLabel="Reservations"
                total={data.statuses.reduce((s, x) => s + x.count, 0)}
                segments={GROUPS.map((g) => ({
                  label: g.label,
                  value: sum(data, g.statuses),
                  color: g.color,
                }))}
              />
            </ChartCard>
            <ChartCard
              title="Top venues by GMV"
              table={{
                head: ['Venue', 'GMV', 'Paid bookings'],
                rows: data.topVenues.map((v) => [v.name, money(v.gmv), v.bookings]),
              }}
            >
              <BarList
                format={(v) => moneyCompact(v)}
                rows={data.topVenues.map((v) => ({
                  key: v.venueId,
                  label: v.name,
                  value: v.gmv,
                  detail: `${v.bookings} paid bookings`,
                  href: can('venues.view') ? `/venues/${v.venueId}` : undefined,
                }))}
              />
            </ChartCard>
          </div>
          <div className="grid-2">
            <ChartCard
              title="New players per day"
              table={{
                head: ['Date', 'New players'],
                rows: data.trends.map((t) => [t.date, t.newUsers]),
              }}
            >
              <ColumnChart
                label="New players per day"
                data={data.trends.map((t) => ({ date: t.date, value: t.newUsers }))}
                format={(v) => compact(v)}
              />
            </ChartCard>
            <ChartCard
              title="New venues per day"
              subtitle="Applications and staff onboarding"
              table={{
                head: ['Date', 'New venues'],
                rows: data.trends.map((t) => [t.date, t.newVenues]),
              }}
            >
              <ColumnChart
                label="New venues per day"
                data={data.trends.map((t) => ({ date: t.date, value: t.newVenues }))}
                format={(v) => compact(v)}
              />
            </ChartCard>
          </div>
          <div className="grid-3">
            <Card title="Needs attention" pad>
              <div className="stack" style={{ gap: 12 }}>
                {data.pending.venues !== null && (
                  <div>
                    <div className="spread">
                      <strong>Venue applications</strong>
                      <Link href="/venues?status=PENDING">Open queue</Link>
                    </div>
                    {data.pending.venues.length ? (
                      data.pending.venues.map((v) => (
                        <Link
                          key={v.id}
                          href={`/venues/${v.id}`}
                          className="spread"
                          style={{ padding: '6px 0', color: 'inherit' }}
                        >
                          <span>
                            {v.name} <span className="muted small">· {v.city}</span>
                          </span>
                          <span className="small muted">{ago(v.submittedAt)}</span>
                        </Link>
                      ))
                    ) : (
                      <p className="small muted" style={{ marginTop: 4 }}>
                        No applications waiting.
                      </p>
                    )}
                  </div>
                )}
                {data.pending.refunds !== null && (
                  <div className="spread">
                    <span>
                      <strong>Refunds</strong>
                      <br />
                      <span className="small muted">
                        {count(data.pending.refunds)} open requests ·{' '}
                        {count(data.pending.awaitingRefund)} cancellations without a request
                      </span>
                    </span>
                    <Link href="/refunds">Review</Link>
                  </div>
                )}
                {data.pending.campaigns !== null && (
                  <div className="spread">
                    <span>
                      <strong>Campaigns to approve</strong>
                      <br />
                      <span className="small muted">
                        {data.pending.campaigns.length
                          ? data.pending.campaigns.map((x) => x.name).join(', ')
                          : 'None waiting'}
                      </span>
                    </span>
                    <Link href="/campaigns">Review</Link>
                  </div>
                )}
              </div>
            </Card>
            <Card title="Push campaigns" pad>
              {data.campaigns ? (
                <div className="stack" style={{ gap: 10 }}>
                  <div className="spread">
                    <span className="muted">Campaigns sent</span>
                    <strong className="num">{count(data.campaigns.sent)}</strong>
                  </div>
                  <div className="spread">
                    <span className="muted">Recipients queued</span>
                    <strong className="num">{count(data.campaigns.recipients)}</strong>
                  </div>
                  <div className="spread">
                    <span className="muted">Accepted by Firebase</span>
                    <strong className="num">{count(data.campaigns.outcomes.DELIVERED ?? 0)}</strong>
                  </div>
                  <div className="spread">
                    <span className="muted">No device / failed</span>
                    <strong className="num">
                      {count(
                        (data.campaigns.outcomes.NO_DEVICES ?? 0) +
                          (data.campaigns.outcomes.FAILED ?? 0),
                      )}
                    </strong>
                  </div>
                  <div className="spread">
                    <span className="muted">Still queued</span>
                    <strong className="num">
                      {count(
                        (data.campaigns.outcomes.PENDING ?? 0) +
                          (data.campaigns.outcomes.PROCESSING ?? 0),
                      )}
                    </strong>
                  </div>
                  <p className="small muted">
                    “Accepted” means Firebase took the message for delivery; it is not proof the
                    phone displayed it.
                  </p>
                </div>
              ) : (
                <Empty title="Campaign data is limited to marketing staff" />
              )}
            </Card>
            <Card
              title="Recent activity"
              pad
              actions={
                data.recentActivity ? (
                  <Link href="/audit" className="small">
                    All logs
                  </Link>
                ) : undefined
              }
            >
              {data.recentActivity ? (
                data.recentActivity.length ? (
                  <div className="stack" style={{ gap: 8 }}>
                    {data.recentActivity.map((e) => (
                      <div key={e.id} className="spread small">
                        <span>{titleCase(e.action.replace(/\./g, '_'))}</span>
                        <span className="muted">{ago(e.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <Empty title="No activity yet" />
                )
              ) : (
                <Empty title="Activity is visible to auditors" />
              )}
            </Card>
          </div>
          <Card title="Quick actions">
            <div className="row">
              {can('venues.review') && (
                <Link className="btn" href="/venues/new">
                  <Icon name="plus" size={16} />
                  Onboard a venue
                </Link>
              )}
              {can('campaigns.create') && (
                <Link className="btn" href="/campaigns?new=1">
                  <Icon name="bell" size={16} />
                  New push campaign
                </Link>
              )}
              {can('announcements.manage') && (
                <Link className="btn" href="/announcements?new=1">
                  <Icon name="megaphone" size={16} />
                  New announcement
                </Link>
              )}
              {can('offers.manage') && (
                <Link className="btn" href="/offers?new=1">
                  <Icon name="ticket" size={16} />
                  New offer
                </Link>
              )}
              {can('admin.users.manage') && (
                <Link className="btn" href="/staff?invite=1">
                  <Icon name="key" size={16} />
                  Invite staff
                </Link>
              )}
              {can('platform.settings.manage') && (
                <Link className="btn" href="/settings">
                  <Icon name="sliders" size={16} />
                  Emergency controls
                </Link>
              )}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
function sum(data: Overview, statuses: readonly string[]) {
  return data.statuses.filter((s) => statuses.includes(s.status)).reduce((n, s) => n + s.count, 0);
}
