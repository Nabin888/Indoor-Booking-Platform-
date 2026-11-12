'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api, query } from '@/lib/client';
import { ago, count } from '@/lib/format';
import { Icon } from '@/components/icons';
import { usePortal } from '@/components/providers';
import { DataTable } from '@/components/table';
import { PageHeader, Pager, StatusBadge, Tabs } from '@/components/ui';

type Row = {
  id: string;
  name: string;
  city: string;
  location: string;
  status: string;
  featured: boolean;
  submittedAt: string | null;
  owner: { name: string; phone: string };
  courts: number;
  bookings: number;
  documents: number;
};
type Page = {
  total: number;
  page: number;
  pageSize: number;
  counts: Record<string, number>;
  rows: Row[];
};
const TABS = [
  'PENDING',
  'ALL',
  'APPROVED',
  'CHANGES_REQUESTED',
  'SUSPENDED',
  'REJECTED',
  'DRAFT',
] as const;
const LABEL: Record<(typeof TABS)[number], string> = {
  PENDING: 'Needs review',
  ALL: 'All',
  APPROVED: 'Live',
  CHANGES_REQUESTED: 'Changes requested',
  SUSPENDED: 'Suspended',
  REJECTED: 'Rejected',
  DRAFT: 'Drafts',
};

function Venues() {
  const { can } = usePortal();
  const router = useRouter();
  const params = useSearchParams();
  const initial = (params.get('status') ?? 'PENDING') as (typeof TABS)[number];
  const [tab, setTab] = useState<(typeof TABS)[number]>(
    TABS.includes(initial) ? initial : 'PENDING',
  );
  const [q, setQ] = useState(params.get('q') ?? '');
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ['venues', tab, q, page],
    queryFn: () =>
      api<Page>(`venues${query({ status: tab === 'ALL' ? undefined : tab, q, page })}`),
    placeholderData: (previous) => previous,
  });
  const counts = list.data?.counts ?? {};
  const countFor = (t: (typeof TABS)[number]) =>
    t === 'ALL'
      ? Object.values(counts).reduce((a, b) => a + b, 0)
      : t === 'PENDING'
        ? (counts.SUBMITTED ?? 0) + (counts.UNDER_REVIEW ?? 0)
        : (counts[t] ?? 0);
  return (
    <>
      <PageHeader
        title="Venues"
        description="Review applications and control which venues players can book. Only approved venues are listed or bookable."
        actions={
          can('venues.review') && (
            <Link className="btn btn-primary" href="/venues/new">
              <Icon name="plus" size={16} />
              Onboard a venue
            </Link>
          )
        }
      />
      <div style={{ marginBottom: 12 }}>
        <Tabs
          value={tab}
          onChange={(t) => {
            setTab(t);
            setPage(1);
            router.replace(`/venues?status=${t}`);
          }}
          items={TABS.map((t) => ({
            value: t,
            label: LABEL[t],
            count: list.data ? countFor(t) : undefined,
          }))}
        />
      </div>
      <DataTable
        rows={list.data?.rows}
        loading={list.isLoading}
        refetching={list.isFetching && !list.isLoading}
        error={list.error}
        retry={() => list.refetch()}
        rowKey={(r) => r.id}
        href={(r) => `/venues/${r.id}`}
        toolbar={
          <input
            className="input"
            type="search"
            placeholder="Search name, city or owner phone"
            aria-label="Search venues"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        }
        empty={{
          title: tab === 'PENDING' ? 'No applications waiting for review' : 'No venues match',
          body: tab === 'PENDING' ? 'New submissions from owners appear here.' : undefined,
        }}
        columns={[
          {
            key: 'name',
            header: 'Venue',
            sort: (r) => r.name,
            render: (r) => (
              <div>
                <Link href={`/venues/${r.id}`}>
                  <strong>{r.name}</strong>
                </Link>
                {r.featured && (
                  <span className="badge info" style={{ marginLeft: 6 }}>
                    Featured
                  </span>
                )}
                <div className="small muted">
                  {r.location}, {r.city}
                </div>
              </div>
            ),
          },
          {
            key: 'owner',
            header: 'Owner',
            render: (r) => (
              <div>
                {r.owner.name}
                <div className="small muted num">{r.owner.phone}</div>
              </div>
            ),
          },
          {
            key: 'status',
            header: 'Status',
            sort: (r) => r.status,
            render: (r) => (
              <StatusBadge status={r.status} label={r.status === 'APPROVED' ? 'Live' : undefined} />
            ),
          },
          {
            key: 'courts',
            header: 'Courts',
            align: 'right',
            sort: (r) => r.courts,
            render: (r) => <span className="num">{r.courts}</span>,
          },
          {
            key: 'documents',
            header: 'Documents',
            align: 'right',
            optional: true,
            sort: (r) => r.documents,
            render: (r) => <span className="num">{r.documents}</span>,
          },
          {
            key: 'bookings',
            header: 'Bookings',
            align: 'right',
            optional: true,
            sort: (r) => r.bookings,
            render: (r) => <span className="num">{count(r.bookings)}</span>,
          },
          {
            key: 'submitted',
            header: 'Submitted',
            sort: (r) => r.submittedAt,
            render: (r) => <span className="muted">{ago(r.submittedAt)}</span>,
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
export default function VenuesPage() {
  return (
    <Suspense>
      <Venues />
    </Suspense>
  );
}
