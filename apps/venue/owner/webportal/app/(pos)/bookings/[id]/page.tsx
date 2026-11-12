'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { use, useState } from 'react';
import { api } from '@/lib/client';
import { CHANNEL, METHOD, money, timeRange, when } from '@/lib/format';
import type { BookingDetail } from '@/lib/types';
import { CollectDialog } from '@/components/collect';
import { useAction, usePos } from '@/components/providers';
import { Button, Card, Failed, Head, Loading, PayPill, StatePill } from '@/components/ui';

export default function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { confirm } = usePos();
  const { run, busy } = useAction();
  const [collecting, setCollecting] = useState(false);
  const booking = useQuery({
    queryKey: ['booking', id],
    queryFn: () => api<BookingDetail>(`bookings/${id}`),
  });
  if (booking.error)
    return (
      <div className="card">
        <Failed error={booking.error} retry={() => booking.refetch()} />
      </div>
    );
  if (!booking.data)
    return (
      <div className="card">
        <Loading rows={8} />
      </div>
    );
  const b = booking.data;
  return (
    <>
      <Head
        title={b.customerName}
        subtitle={
          <span className="row">
            <StatePill state={b.state} />
            <PayPill state={b.paymentState} />
            <span className="code num">{b.code}</span>
          </span>
        }
        actions={
          <>
            {b.outstanding > 0 && (
              <Button variant="primary" icon="wallet" onClick={() => setCollecting(true)}>
                Collect {money(b.outstanding)}
              </Button>
            )}
            {b.canCheckIn && (
              <Button
                icon="checkCircle"
                busy={busy}
                onClick={() =>
                  run(() => api(`bookings/${b.id}/check-in`, { method: 'POST' }), 'Checked in')
                }
              >
                Check in
              </Button>
            )}
            {b.state !== 'AWAITING_PAYMENT' && (
              <Link className="btn" href={`/invoice/${b.id}`}>
                Invoice
              </Link>
            )}
            {b.canCancel && (
              <Button
                variant="danger"
                busy={busy}
                onClick={async () => {
                  const answer = await confirm({
                    title: 'Cancel this booking?',
                    description:
                      b.paid > 0
                        ? `${money(b.paid)} was collected. Refund it to the customer at the counter.`
                        : 'The hours become free to book again.',
                    confirmLabel: 'Cancel booking',
                    danger: true,
                    reason: true,
                  });
                  if (answer)
                    await run(
                      () => api(`bookings/${b.id}/cancel`, { body: { reason: answer.reason } }),
                      'Booking cancelled',
                    );
                }}
              >
                Cancel booking
              </Button>
            )}
          </>
        }
      />
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <Card title="Booking">
          <dl
            style={{
              display: 'grid',
              gridTemplateColumns: '150px 1fr',
              gap: '10px 16px',
              margin: 0,
            }}
          >
            <dt className="muted">Customer</dt>
            <dd style={{ margin: 0 }}>
              {b.customerName} <span className="muted num">· {b.customerPhone}</span>
            </dd>
            <dt className="muted">Court</dt>
            <dd style={{ margin: 0 }}>{b.courtName}</dd>
            <dt className="muted">Time</dt>
            <dd style={{ margin: 0 }}>
              {when(b.startsAt)} ({timeRange(b.startsAt, b.endsAt)})
            </dd>
            <dt className="muted">Source</dt>
            <dd style={{ margin: 0 }}>{CHANNEL[b.channel]}</dd>
            <dt className="muted">Booked</dt>
            <dd style={{ margin: 0 }}>{when(b.createdAt)}</dd>
            {b.equipment.length > 0 && (
              <>
                <dt className="muted">Equipment</dt>
                <dd style={{ margin: 0 }}>
                  {b.equipment.map((e) => `${e.quantity}× ${e.name}`).join(', ')}
                </dd>
              </>
            )}
          </dl>
        </Card>
        <Card title="Payment">
          <dl
            className="num"
            style={{
              display: 'grid',
              gridTemplateColumns: '150px 1fr',
              gap: '10px 16px',
              margin: 0,
            }}
          >
            <dt className="muted">Court</dt>
            <dd style={{ margin: 0 }}>{money(b.courtTotal)}</dd>
            {b.equipmentTotal > 0 && (
              <>
                <dt className="muted">Equipment</dt>
                <dd style={{ margin: 0 }}>{money(b.equipmentTotal)}</dd>
              </>
            )}
            {b.discount > 0 && (
              <>
                <dt className="muted">Discount</dt>
                <dd style={{ margin: 0 }}>−{money(b.discount)}</dd>
              </>
            )}
            <dt>
              <strong>Total</strong>
            </dt>
            <dd style={{ margin: 0 }}>
              <strong>{money(b.total)}</strong>
            </dd>
            <dt className="muted">Paid</dt>
            <dd style={{ margin: 0 }}>{money(b.paid)}</dd>
            <dt className="muted">Balance due</dt>
            <dd style={{ margin: 0, color: b.outstanding ? 'var(--danger)' : undefined }}>
              <strong>{money(b.outstanding)}</strong>
            </dd>
          </dl>
          <h3 style={{ fontSize: 15, margin: '18px 0 8px' }}>Payments received</h3>
          {b.payments.length ? (
            <div className="stack" style={{ gap: 8 }}>
              {b.payments.map((p, i) => (
                <div
                  key={i}
                  className="spread"
                  style={{ borderBottom: '1px solid var(--border)', paddingBottom: 6 }}
                >
                  <span>
                    {METHOD[p.method as keyof typeof METHOD] ?? p.method}{' '}
                    <span className="small muted">
                      · {p.kind === 'ONLINE' ? 'paid in the app' : 'at the counter'}
                      {p.at ? ` · ${when(p.at)}` : ''}
                      {p.note ? ` · ${p.note}` : ''}
                    </span>
                  </span>
                  <strong className="num">{money(p.amount)}</strong>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">Nothing received yet.</p>
          )}
        </Card>
      </div>
      {collecting && (
        <CollectDialog bookingId={b.id} due={b.outstanding} onClose={() => setCollecting(false)} />
      )}
    </>
  );
}
