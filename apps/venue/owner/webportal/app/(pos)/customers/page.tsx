'use client';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, query } from '@/lib/client';
import { CHANNEL, money, when } from '@/lib/format';
import { usePos } from '@/components/providers';
import { Card, Empty, Failed, Head, Loading } from '@/components/ui';

type Customer = {
  id: string;
  name: string;
  phone: string;
  bookings: number;
  spent: number;
  lastVisit: string;
  channels: ('APP' | 'WALK_IN' | 'PHONE')[];
};

export default function CustomersPage() {
  const router = useRouter();
  const { venue } = usePos();
  const [q, setQ] = useState('');
  const list = useQuery({
    queryKey: ['customers', venue.id, q],
    queryFn: () =>
      api<Customer[]>(`venues/${encodeURIComponent(venue.id)}/customers${query({ q })}`),
    placeholderData: (p) => p,
  });
  return (
    <>
      <Head
        title="Customers"
        subtitle="People who have booked at this venue, through the app or at the counter."
      />
      <Card pad={false}>
        <div style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
          <input
            className="input"
            style={{ maxWidth: 320 }}
            type="search"
            placeholder="Name or phone"
            aria-label="Search customers"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        {list.error ? (
          <Failed error={list.error} retry={() => list.refetch()} />
        ) : !list.data ? (
          <Loading />
        ) : !list.data.length ? (
          <Empty title="No customers yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th className="right">Bookings</th>
                  <th className="right">Paid to you</th>
                  <th>Last visit</th>
                  <th>Books via</th>
                </tr>
              </thead>
              <tbody>
                {list.data.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => router.push(`/bookings?search=${encodeURIComponent(c.phone)}`)}
                  >
                    <td>
                      <strong style={{ fontWeight: 600 }}>{c.name}</strong>
                    </td>
                    <td className="num">{c.phone}</td>
                    <td className="right num">{c.bookings}</td>
                    <td className="right num">{money(c.spent)}</td>
                    <td className="num">{when(c.lastVisit)}</td>
                    <td>{c.channels.map((ch) => CHANNEL[ch]).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
