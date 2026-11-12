'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, query } from '@/lib/client';
import { count, day } from '@/lib/format';
import { DataTable } from '@/components/table';
import { PageHeader, Pager } from '@/components/ui';

type Row = {
  id: string;
  name: string;
  sportId: string;
  createdAt: string;
  members: number;
  messages: number;
  captain: string | null;
};
type Page = { total: number; page: number; pageSize: number; rows: Row[] };

export default function TeamsPage() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ['teams', q, page],
    queryFn: () => api<Page>(`teams${query({ q, page })}`),
    placeholderData: (p) => p,
  });
  return (
    <>
      <PageHeader
        title="Teams"
        description="Player-created teams. Read-only: team chat content is private and not shown here."
      />
      <DataTable
        rows={list.data?.rows}
        loading={list.isLoading}
        refetching={list.isFetching && !list.isLoading}
        error={list.error}
        retry={() => list.refetch()}
        rowKey={(r) => r.id}
        toolbar={
          <input
            className="input"
            type="search"
            placeholder="Team name"
            aria-label="Search teams"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        }
        empty={{ title: 'No teams yet', body: 'Teams appear when players create them in the app.' }}
        columns={[
          {
            key: 'name',
            header: 'Team',
            sort: (r) => r.name,
            render: (r) => <strong>{r.name}</strong>,
          },
          { key: 'sport', header: 'Sport', sort: (r) => r.sportId, render: (r) => r.sportId },
          { key: 'captain', header: 'Captain', render: (r) => r.captain ?? '—' },
          {
            key: 'members',
            header: 'Members',
            align: 'right',
            sort: (r) => r.members,
            render: (r) => <span className="num">{count(r.members)}</span>,
          },
          {
            key: 'messages',
            header: 'Messages',
            align: 'right',
            sort: (r) => r.messages,
            render: (r) => <span className="num">{count(r.messages)}</span>,
          },
          {
            key: 'created',
            header: 'Created',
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
