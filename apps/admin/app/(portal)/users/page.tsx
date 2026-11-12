'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api, query } from '@/lib/client';
import { ago, count, day } from '@/lib/format';
import { DataTable } from '@/components/table';
import { PageHeader, Pager, StatusBadge } from '@/components/ui';

type Row = {
  id: string;
  name: string;
  phone: string;
  role: string;
  createdAt: string;
  suspendedAt: string | null;
  bookings: number;
  venues: number;
  lastActiveAt: string | null;
};
type Page = { total: number; page: number; pageSize: number; rows: Row[] };

function Users() {
  const params = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ['users', q, status, role, page],
    queryFn: () => api<Page>(`users${query({ q, status, role, page })}`),
    placeholderData: (previous) => previous,
  });
  return (
    <>
      <PageHeader
        title="Customers"
        description="Players and venue owners. Use this for support investigations and account suspensions."
      />
      <DataTable
        rows={list.data?.rows}
        loading={list.isLoading}
        refetching={list.isFetching && !list.isLoading}
        error={list.error}
        retry={() => list.refetch()}
        rowKey={(r) => r.id}
        href={(r) => `/users/${r.id}`}
        toolbar={
          <>
            <input
              className="input"
              type="search"
              placeholder="Name or phone"
              aria-label="Search customers"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
            <select
              className="select"
              aria-label="Role"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Players and owners</option>
              <option value="PLAYER">Players</option>
              <option value="VENUE_OWNER">Venue owners</option>
            </select>
            <select
              className="select"
              aria-label="Account status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Any status</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
          </>
        }
        empty={{ title: 'No customers match' }}
        columns={[
          {
            key: 'name',
            header: 'Name',
            sort: (r) => r.name,
            render: (r) => (
              <Link href={`/users/${r.id}`}>
                <strong>{r.name}</strong>
              </Link>
            ),
          },
          { key: 'phone', header: 'Phone', render: (r) => <span className="num">{r.phone}</span> },
          {
            key: 'role',
            header: 'Role',
            sort: (r) => r.role,
            render: (r) => (r.role === 'VENUE_OWNER' ? `Venue owner (${r.venues})` : 'Player'),
          },
          {
            key: 'status',
            header: 'Status',
            render: (r) => <StatusBadge status={r.suspendedAt ? 'SUSPENDED' : 'ACTIVE'} />,
          },
          {
            key: 'bookings',
            header: 'Bookings',
            align: 'right',
            sort: (r) => r.bookings,
            render: (r) => <span className="num">{count(r.bookings)}</span>,
          },
          {
            key: 'active',
            header: 'Last active',
            sort: (r) => r.lastActiveAt,
            render: (r) => <span className="muted">{ago(r.lastActiveAt)}</span>,
          },
          {
            key: 'joined',
            header: 'Joined',
            optional: true,
            sort: (r) => r.createdAt,
            render: (r) => <span className="muted">{day(r.createdAt)}</span>,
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
export default function UsersPage() {
  return (
    <Suspense>
      <Users />
    </Suspense>
  );
}
