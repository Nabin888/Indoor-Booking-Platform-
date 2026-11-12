'use client';
import { useRouter } from 'next/navigation';
import { CHANNEL, timeRange, when } from '@/lib/format';
import type { BookingRow } from '@/lib/types';
import { ChannelIcon, Empty, PayPill, StatePill } from './ui';

export function BookingTable({
  rows,
  showDate = false,
}: {
  rows: BookingRow[];
  showDate?: boolean;
}) {
  const router = useRouter();
  if (!rows.length)
    return (
      <Empty title="No bookings to show">
        New bookings from the app, walk-ins and phone calls appear here.
      </Empty>
    );
  return (
    <div className="table-wrap" style={{ padding: '0 6px 8px' }}>
      <table className="data">
        <thead>
          <tr>
            <th>Customer</th>
            <th>Court</th>
            <th>Time</th>
            <th>Source</th>
            <th>Payment</th>
            <th>Status</th>
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id} onClick={() => router.push(`/bookings/${b.id}`)}>
              <td>{b.customerName}</td>
              <td>{b.courtName}</td>
              <td className="num" style={{ whiteSpace: 'nowrap' }}>
                {showDate ? when(b.startsAt) : timeRange(b.startsAt, b.endsAt)}
              </td>
              <td>
                <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                  <ChannelIcon channel={b.channel} />
                  {CHANNEL[b.channel]}
                </span>
              </td>
              <td>
                <PayPill state={b.paymentState} />
              </td>
              <td>
                <StatePill state={b.state} />
              </td>
              <td className="right muted">•••</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
