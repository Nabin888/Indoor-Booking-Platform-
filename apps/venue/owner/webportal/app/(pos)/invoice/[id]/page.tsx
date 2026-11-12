'use client';
import { useQuery } from '@tanstack/react-query';
import { use } from 'react';
import { api } from '@/lib/client';
import { METHOD, money, timeRange, when } from '@/lib/format';
import type { BookingDetail } from '@/lib/types';
import { Logo } from '@/components/icons';
import { Button, Failed, Loading } from '@/components/ui';

/** Printable invoice / receipt for a booking. Use the browser's print dialog to print or save as PDF. */
export default function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const booking = useQuery({
    queryKey: ['booking', id],
    queryFn: () => api<BookingDetail>(`bookings/${id}`),
  });
  if (booking.error)
    return (
      <div className="card">
        <Failed error={booking.error} />
      </div>
    );
  if (!booking.data)
    return (
      <div className="card">
        <Loading />
      </div>
    );
  const b = booking.data;
  const pan = b.venue.application?.panNumber;
  return (
    <>
      <div className="row no-print" style={{ marginBottom: 16 }}>
        <Button variant="primary" icon="printer" onClick={() => window.print()}>
          Print or save PDF
        </Button>
        <Button onClick={() => history.back()}>Back</Button>
      </div>
      <article className="card" style={{ maxWidth: 720, padding: 32 }}>
        <div className="spread" style={{ alignItems: 'flex-start' }}>
          <div>
            <h1 style={{ fontSize: 24 }}>{b.venue.name}</h1>
            <p className="muted">
              {b.venue.location}, {b.venue.city}
              {pan ? ` · PAN ${pan}` : ''}
            </p>
          </div>
          <div style={{ textAlign: 'right' }}>
            <strong style={{ fontSize: 18 }}>{b.outstanding ? 'Invoice' : 'Receipt'}</strong>
            <p className="muted num">{b.code}</p>
            <p className="muted small">Issued {when(new Date().toISOString())}</p>
          </div>
        </div>
        <div
          style={{
            margin: '22px 0',
            padding: '12px 0',
            borderTop: '1px solid var(--border)',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <strong>Billed to</strong>
          <p>
            {b.customerName} · <span className="num">{b.customerPhone}</span>
          </p>
        </div>
        <table className="data" style={{ marginBottom: 16 }}>
          <thead>
            <tr>
              <th>Item</th>
              <th className="right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {(b.hours.length
              ? b.hours
              : [{ startsAt: b.startsAt, endsAt: b.endsAt, price: b.courtTotal }]
            ).map((h) => (
              <tr key={h.startsAt} style={{ cursor: 'default' }}>
                <td>
                  {b.courtName} · {when(h.startsAt).split(',')[0]} {timeRange(h.startsAt, h.endsAt)}
                </td>
                <td className="right num">{money(h.price)}</td>
              </tr>
            ))}
            {b.equipment.map((e) => (
              <tr key={e.name} style={{ cursor: 'default' }}>
                <td>
                  {e.quantity} × {e.name}
                </td>
                <td className="right num">{money(e.quantity * e.unitPrice)}</td>
              </tr>
            ))}
            {b.discount > 0 && (
              <tr style={{ cursor: 'default' }}>
                <td>Discount</td>
                <td className="right num">−{money(b.discount)}</td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="stack num" style={{ gap: 6, marginLeft: 'auto', maxWidth: 300 }}>
          <div className="spread">
            <strong>Total</strong>
            <strong>{money(b.total)}</strong>
          </div>
          {b.payments.map((p, i) => (
            <div key={i} className="spread small">
              <span>Paid · {METHOD[p.method as keyof typeof METHOD] ?? p.method}</span>
              <span>−{money(p.amount)}</span>
            </div>
          ))}
          <div className="spread" style={{ borderTop: '1px solid var(--border)', paddingTop: 6 }}>
            <strong>Balance due</strong>
            <strong>{money(b.outstanding)}</strong>
          </div>
        </div>
        <p className="small muted" style={{ marginTop: 28 }}>
          Booked with Kheldim · Book. Play. Belong.
        </p>
        <div className="row small muted" style={{ marginTop: 6, gap: 6 }}>
          <Logo size={14} /> kheldim.com.np
        </div>
      </article>
    </>
  );
}
