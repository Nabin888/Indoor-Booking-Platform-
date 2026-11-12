'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, download, query } from '@/lib/client';
import { count, money, when } from '@/lib/format';
import { usePortal } from '@/components/providers';
import { defaultRange, RangePicker } from '@/components/range';
import { DataTable } from '@/components/table';
import {
  Button,
  Card,
  ErrorState,
  PageHeader,
  Pager,
  Skeleton,
  Stat,
  StatusBadge,
  Tabs,
} from '@/components/ui';

type Summary = {
  bookings: number;
  gmv: number;
  collectedOnline: number;
  onlinePayments: number;
  cashRecorded: number;
  commission: number;
  venueShare: number;
  platformFundedDiscounts: number;
  venueFundedDiscounts: number;
  refundsCompleted: number;
  refundsCompletedCount: number;
  refundsOpen: number;
  refundsOpenCount: number;
};
type Settlement = {
  venueId: string;
  name: string;
  city: string;
  bookings: number;
  gmv: number;
  collectedOnline: number;
  collectedAtVenue: number;
  commission: number;
  venueShare: number;
  payableToVenue: number;
};
type Payment = {
  id: string;
  bookingId: string;
  bookingCode: string;
  bookingStatus: string;
  venueName: string;
  provider: string;
  status: string;
  outcome: string;
  amount: number;
  providerReference: string | null;
  createdAt: string;
  verifiedAt: string | null;
};

export default function FinancePage() {
  const { can, toast } = usePortal();
  const [range, setRange] = useState(defaultRange);
  const [tab, setTab] = useState<'settlements' | 'payments'>('settlements');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [page, setPage] = useState(1);
  const params = query({ from: range.from, to: range.to });
  const summary = useQuery({
    queryKey: ['finance', 'summary', params],
    queryFn: () => api<Summary>(`finance/summary${params}`),
    placeholderData: (p) => p,
  });
  const settlements = useQuery({
    queryKey: ['finance', 'settlements', params],
    queryFn: () => api<Settlement[]>(`finance/settlements${params}`),
    enabled: tab === 'settlements',
    placeholderData: (p) => p,
  });
  const payments = useQuery({
    queryKey: ['finance', 'payments', paymentStatus, page],
    queryFn: () =>
      api<{ total: number; page: number; pageSize: number; rows: Payment[] }>(
        `finance/payments${query({ status: paymentStatus, page })}`,
      ),
    enabled: tab === 'payments',
    placeholderData: (p) => p,
  });
  const s = summary.data;
  const exportCsv = (type: 'bookings' | 'settlements') =>
    download(`finance/export${query({ type, from: range.from, to: range.to })}`).then(
      () => toast('Export downloaded. The export is recorded in the audit log.'),
      (e: Error) => toast(e.message, 'error'),
    );
  return (
    <>
      <PageHeader
        title="Payments & finance"
        description="Booking value, money collected, Kheldim’s commission and what each venue is owed. Amounts are in Nepalese rupees."
        actions={
          can('finance.export') && (
            <>
              <Button icon="download" onClick={() => exportCsv('bookings')}>
                Bookings CSV
              </Button>
              <Button icon="download" onClick={() => exportCsv('settlements')}>
                Settlements CSV
              </Button>
            </>
          )
        }
      />
      <div style={{ marginBottom: 16 }}>
        <RangePicker value={range} onChange={setRange} />
      </div>
      {summary.error ? (
        <Card>
          <ErrorState error={summary.error} retry={() => summary.refetch()} />
        </Card>
      ) : !s ? (
        <div className="grid-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="card stat">
              <Skeleton height={14} width="50%" />
              <Skeleton height={28} width="70%" />
            </div>
          ))}
        </div>
      ) : (
        <div className={['stack', summary.isFetching && 'refetching'].filter(Boolean).join(' ')}>
          <div className="grid-4">
            <Stat
              label="Gross booking value"
              value={money(s.gmv)}
              hint={`${count(s.bookings)} paid bookings. Includes amounts paid at venues.`}
            />
            <Stat
              label="Collected online"
              value={money(s.collectedOnline)}
              hint={`${count(s.onlinePayments)} verified eSewa payments into Kheldim’s account`}
            />
            <Stat
              label="Kheldim commission"
              value={money(s.commission)}
              hint={`Net of ${money(s.platformFundedDiscounts)} platform-funded discounts`}
            />
            <Stat
              label="Venue share"
              value={money(s.venueShare)}
              hint={`Venue-funded discounts: ${money(s.venueFundedDiscounts)}`}
            />
          </div>
          <div className="grid-3">
            <Stat
              label="Cash recorded by venues"
              value={money(s.cashRecorded)}
              hint="Walk-ins. Collected by the venue, not by Kheldim."
            />
            <Stat
              label="Refunds completed"
              value={money(s.refundsCompleted)}
              hint={`${count(s.refundsCompletedCount)} refunds in this range`}
            />
            <Stat
              label="Refunds open"
              value={money(s.refundsOpen)}
              hint={
                <>
                  {count(s.refundsOpenCount)} awaiting approval or payout ·{' '}
                  <Link href="/refunds">Review</Link>
                </>
              }
            />
          </div>
        </div>
      )}
      <div style={{ margin: '20px 0 12px' }}>
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'settlements', label: 'Venue settlements' },
            { value: 'payments', label: 'Payments' },
          ]}
        />
      </div>
      {tab === 'settlements' ? (
        <DataTable
          rows={settlements.data}
          loading={settlements.isLoading}
          refetching={settlements.isFetching && !settlements.isLoading}
          error={settlements.error}
          retry={() => settlements.refetch()}
          rowKey={(r) => r.venueId}
          toolbar={
            <span className="small muted">
              Estimated from bookings confirmed in the selected range. This is not a payout record:
              Kheldim holds online advances, and “payable to venue” is the advance minus commission
              (negative means the venue owes Kheldim).
            </span>
          }
          empty={{ title: 'No paid bookings in this range' }}
          columns={[
            {
              key: 'venue',
              header: 'Venue',
              sort: (r) => r.name,
              render: (r) => (
                <div>
                  {can('venues.view') ? (
                    <Link href={`/venues/${r.venueId}`}>{r.name}</Link>
                  ) : (
                    r.name
                  )}
                  <div className="small muted">{r.city}</div>
                </div>
              ),
            },
            {
              key: 'bookings',
              header: 'Bookings',
              align: 'right',
              sort: (r) => r.bookings,
              render: (r) => <span className="num">{count(r.bookings)}</span>,
            },
            {
              key: 'gmv',
              header: 'GMV',
              align: 'right',
              sort: (r) => r.gmv,
              render: (r) => <span className="num">{money(r.gmv)}</span>,
            },
            {
              key: 'online',
              header: 'Collected online',
              align: 'right',
              sort: (r) => r.collectedOnline,
              render: (r) => <span className="num">{money(r.collectedOnline)}</span>,
            },
            {
              key: 'venue-collected',
              header: 'Collected at venue',
              align: 'right',
              optional: true,
              sort: (r) => r.collectedAtVenue,
              render: (r) => <span className="num">{money(r.collectedAtVenue)}</span>,
            },
            {
              key: 'commission',
              header: 'Commission',
              align: 'right',
              sort: (r) => r.commission,
              render: (r) => <span className="num">{money(r.commission)}</span>,
            },
            {
              key: 'payable',
              header: 'Payable to venue',
              align: 'right',
              sort: (r) => r.payableToVenue,
              render: (r) => (
                <strong
                  className="num"
                  style={{ color: r.payableToVenue < 0 ? 'var(--danger)' : undefined }}
                >
                  {money(r.payableToVenue)}
                </strong>
              ),
            },
          ]}
        />
      ) : (
        <DataTable
          rows={payments.data?.rows}
          loading={payments.isLoading}
          refetching={payments.isFetching && !payments.isLoading}
          error={payments.error}
          retry={() => payments.refetch()}
          rowKey={(r) => r.id}
          href={can('bookings.view') ? (r) => `/bookings/${r.bookingId}` : undefined}
          toolbar={
            <select
              className="select"
              aria-label="Payment status"
              value={paymentStatus}
              onChange={(e) => {
                setPaymentStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All payments</option>
              <option value="VERIFIED">Verified</option>
              <option value="PENDING">Not verified (in progress or abandoned)</option>
            </select>
          }
          empty={{ title: 'No payments' }}
          columns={[
            {
              key: 'booking',
              header: 'Booking',
              render: (r) => <span className="code">{r.bookingCode}</span>,
            },
            { key: 'venue', header: 'Venue', sort: (r) => r.venueName, render: (r) => r.venueName },
            {
              key: 'provider',
              header: 'Method',
              render: (r) =>
                r.provider === 'cash'
                  ? 'Cash (walk-in)'
                  : r.provider === 'esewa-sdk'
                    ? 'eSewa app'
                    : 'eSewa web',
            },
            {
              key: 'outcome',
              header: 'Outcome',
              sort: (r) => r.outcome,
              render: (r) => (
                <StatusBadge
                  status={r.outcome}
                  label={r.outcome === 'IN_PROGRESS' ? 'In progress' : undefined}
                />
              ),
            },
            {
              key: 'amount',
              header: 'Amount',
              align: 'right',
              sort: (r) => r.amount,
              render: (r) => <span className="num">{money(r.amount, true)}</span>,
            },
            {
              key: 'reference',
              header: 'eSewa reference',
              optional: true,
              render: (r) =>
                r.providerReference ? <span className="code">{r.providerReference}</span> : '—',
            },
            {
              key: 'created',
              header: 'Started',
              sort: (r) => r.createdAt,
              render: (r) => <span className="muted small">{when(r.createdAt)}</span>,
            },
          ]}
          footer={
            payments.data && (
              <Pager
                page={page}
                pageSize={payments.data.pageSize}
                total={payments.data.total}
                onPage={setPage}
              />
            )
          }
        />
      )}
    </>
  );
}
