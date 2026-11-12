'use client';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api, query } from '@/lib/client';
import type { BookingRow } from '@/lib/types';
import { BookingTable } from '@/components/booking-table';
import { usePos } from '@/components/providers';
import { Button, Failed, Head, Loading } from '@/components/ui';

function Bookings() {
  const params = useSearchParams();
  const { venue } = usePos();
  const [date, setDate] = useState(params.get('date') ?? '');
  const [state, setState] = useState(params.get('state') ?? '');
  const [channel, setChannel] = useState('');
  const [search, setSearch] = useState(params.get('search') ?? '');
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ['bookings', venue.id, date, state, channel, search, page],
    queryFn: () =>
      api<{ total: number; pageSize: number; rows: BookingRow[] }>(
        `venues/${encodeURIComponent(venue.id)}/bookings${query({ date, state, channel, search, page })}`,
      ),
    placeholderData: (p) => p,
  });
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  return (
    <>
      <Head
        title="All bookings"
        subtitle="App bookings, walk-ins and phone bookings for this venue."
      />
      <section className="card">
        <div className="row" style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
          <input
            className="input"
            style={{ width: 260 }}
            type="search"
            placeholder="Name, phone or booking code"
            aria-label="Search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <input
            className="input"
            style={{ width: 170 }}
            type="date"
            aria-label="Play date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setPage(1);
            }}
          />
          <select
            className="select"
            style={{ width: 190 }}
            aria-label="Status"
            value={state}
            onChange={(e) => {
              setState(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Any status</option>
            <option value="UPCOMING">Upcoming</option>
            <option value="IN_PLAY">In play</option>
            <option value="CHECKED_IN">Checked in</option>
            <option value="COMPLETED">Completed</option>
            <option value="AWAITING_PAYMENT">Awaiting payment</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          <select
            className="select"
            style={{ width: 160 }}
            aria-label="Source"
            value={channel}
            onChange={(e) => {
              setChannel(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All sources</option>
            <option value="APP">App</option>
            <option value="WALK_IN">Walk-in</option>
            <option value="PHONE">Phone</option>
          </select>
          {(date || state || channel || search) && (
            <Button
              variant="ghost"
              onClick={() => {
                setDate('');
                setState('');
                setChannel('');
                setSearch('');
              }}
            >
              Clear
            </Button>
          )}
        </div>
        {list.error ? (
          <Failed error={list.error} retry={() => list.refetch()} />
        ) : !list.data ? (
          <Loading />
        ) : (
          <BookingTable rows={list.data.rows} showDate />
        )}
        {list.data && (
          <div
            className="spread"
            style={{ padding: '10px 16px', borderTop: '1px solid var(--border)' }}
          >
            <span className="muted num">{list.data.total} bookings</span>
            <div className="row">
              <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <span className="num small">
                Page {page} of {pages}
              </span>
              <Button size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </section>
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
