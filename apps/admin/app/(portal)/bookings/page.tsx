'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api, query } from '@/lib/client';
import { money, when } from '@/lib/format';
import { DataTable } from '@/components/table';
import { PageHeader, Pager, StatusBadge } from '@/components/ui';

type Row = {
  id: string;
  code: string;
  status: string;
  venueName: string;
  courtName: string;
  customerName: string;
  customerPhone: string;
  startsAt: string;
  createdAt: string;
  total: number;
  advance: number;
  discount: number;
  paymentProvider: string | null;
  paymentStatus: string | null;
};
type Page = { total: number; page: number; pageSize: number; rows: Row[] };
const STATUSES = [
  'PAYMENT_PENDING',
  'CONFIRMED',
  'CHECKED_IN',
  'COMPLETED',
  'CANCELLED',
  'EXPIRED',
  'REFUND_PENDING',
  'REFUNDED',
];

function Bookings() {
  const params = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ['bookings', q, status, from, to, page],
    queryFn: () => api<Page>(`bookings${query({ q, status, from, to, page })}`),
    placeholderData: (previous) => previous,
  });
  const reset = () => setPage(1);
  return (
    <>
      <PageHeader
        title="Bookings"
        description="Every reservation, its payment state and history. Search by booking code, customer phone or name."
      />
      <DataTable
        rows={list.data?.rows}
        loading={list.isLoading}
        refetching={list.isFetching && !list.isLoading}
        error={list.error}
        retry={() => list.refetch()}
        rowKey={(r) => r.id}
        href={(r) => `/bookings/${r.id}`}
        toolbar={
          <>
            <input
              className="input"
              type="search"
              placeholder="KHL-… code, phone or name"
              aria-label="Search bookings"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                reset();
              }}
            />
            <select
              className="select"
              aria-label="Status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                reset();
              }}
            >
              <option value="">All statuses</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <label className="row small muted">
              Play date from{' '}
              <input
                className="input"
                style={{ minWidth: 0, width: 150 }}
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  reset();
                }}
              />
            </label>
            <label className="row small muted">
              to{' '}
              <input
                className="input"
                style={{ minWidth: 0, width: 150 }}
                type="date"
                value={to}
                min={from}
                onChange={(e) => {
                  setTo(e.target.value);
                  reset();
                }}
              />
            </label>
          </>
        }
        empty={{ title: 'No bookings match these filters' }}
        columns={[
          {
            key: 'code',
            header: 'Code',
            sort: (r) => r.code,
            render: (r) => (
              <Link href={`/bookings/${r.id}`} className="code">
                {r.code}
              </Link>
            ),
          },
          {
            key: 'customer',
            header: 'Customer',
            sort: (r) => r.customerName,
            render: (r) => (
              <div>
                {r.customerName}
                <div className="small muted num">{r.customerPhone}</div>
              </div>
            ),
          },
          {
            key: 'venue',
            header: 'Venue · court',
            sort: (r) => r.venueName,
            render: (r) => (
              <div>
                {r.venueName}
                <div className="small muted">{r.courtName}</div>
              </div>
            ),
          },
          {
            key: 'starts',
            header: 'Plays at',
            sort: (r) => r.startsAt,
            render: (r) => when(r.startsAt),
          },
          {
            key: 'status',
            header: 'Status',
            sort: (r) => r.status,
            render: (r) => <StatusBadge status={r.status} />,
          },
          {
            key: 'payment',
            header: 'Payment',
            optional: true,
            render: (r) =>
              r.paymentProvider ? (
                <span className="small">
                  {r.paymentProvider === 'cash' ? 'Cash (walk-in)' : 'eSewa'} ·{' '}
                  {r.paymentStatus?.toLowerCase()}
                </span>
              ) : (
                <span className="muted small">Not started</span>
              ),
          },
          {
            key: 'total',
            header: 'Total',
            align: 'right',
            sort: (r) => r.total,
            render: (r) => (
              <span className="num">
                {money(r.total)}
                {r.discount > 0 && <div className="small muted">−{money(r.discount)} offer</div>}
              </span>
            ),
          },
          {
            key: 'created',
            header: 'Created',
            optional: true,
            sort: (r) => r.createdAt,
            render: (r) => <span className="muted small">{when(r.createdAt)}</span>,
          },
        ]}
        footer={
          list.data && (
            <Pager
              page={page}
              pageSize={list.data.pageSize}
              total={list.data.total}
              onPage={setPage}
            />
          )
        }
      />
    </>
  );
}
export default function BookingsPage() {
  return (
    <Suspense>
      <Bookings />
    </Suspense>
  );
}
