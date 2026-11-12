'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { use, useState } from 'react';
import { api } from '@/lib/client';
import { money, titleCase, when } from '@/lib/format';
import { useAction, usePortal } from '@/components/providers';
import {
  Button,
  Card,
  Dialog,
  ErrorState,
  Field,
  LoadingRows,
  PageHeader,
  StatusBadge,
} from '@/components/ui';

type Booking = {
  id: string;
  code: string;
  status: string;
  courtName: string;
  startsAt: string;
  endsAt: string;
  createdAt: string;
  confirmedAt: string | null;
  expiresAt: string;
  total: number;
  courtTotal: number;
  equipmentTotal: number;
  discount: number;
  discountFundedBy: string | null;
  advance: number;
  remaining: number;
  commission: number;
  venue: { id: string; name: string; city: string };
  user: { id: string; name: string; phone: string };
  hours: { id: string; startsAt: string; endsAt: string; price: number }[];
  equipment: {
    id: string;
    quantity: number;
    size: string | null;
    unitPrice: number;
    equipment: { name: string };
  }[];
  payment: {
    provider: string;
    status: string;
    amount: number;
    transactionUuid: string;
    providerReference: string | null;
    verifiedAt: string | null;
    createdAt: string;
  } | null;
  ledger: { amount: number; venueSettlement: number; createdAt: string } | null;
  offer: { code: string; name: string } | null;
  refundRequests: {
    id: string;
    amount: number;
    status: string;
    reason: string;
    createdAt: string;
    providerReference: string | null;
  }[];
  history: {
    id: string;
    actorType: string;
    action: string;
    reason: string | null;
    createdAt: string;
  }[];
};

export default function BookingDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can, toast } = usePortal();
  const { run, busy } = useAction();
  const [refunding, setRefunding] = useState(false);
  const booking = useQuery({
    queryKey: ['booking', id],
    queryFn: () => api<Booking>(`bookings/${id}`),
  });
  if (booking.error)
    return (
      <Card>
        <ErrorState error={booking.error} retry={() => booking.refetch()} />
      </Card>
    );
  if (!booking.data)
    return (
      <Card>
        <LoadingRows rows={8} />
      </Card>
    );
  const b = booking.data;
  const online =
    b.payment && b.payment.provider !== 'cash' && b.payment.status === 'VERIFIED'
      ? b.payment.amount
      : 0;
  const refunded = b.refundRequests
    .filter((r) => r.status === 'COMPLETED')
    .reduce((s, r) => s + r.amount, 0);
  const openRefund = b.refundRequests.some(
    (r) => r.status === 'REQUESTED' || r.status === 'APPROVED',
  );
  const canReverify =
    can('bookings.manage') &&
    b.payment &&
    b.payment.status !== 'VERIFIED' &&
    b.payment.provider !== 'cash';
  return (
    <>
      <PageHeader
        title={`Booking ${b.code}`}
        description={
          <span className="row">
            <StatusBadge status={b.status} /> {b.venue.name} · {b.courtName}
          </span>
        }
        actions={
          <>
            {canReverify && (
              <Button
                busy={busy}
                onClick={() =>
                  run(
                    () =>
                      api<{ outcome: string; paymentStatus: string | null }>(
                        `bookings/${b.id}/reverify`,
                        { method: 'POST' },
                      ),
                    (r) =>
                      r.outcome === 'verified'
                        ? 'eSewa confirmed the payment; booking updated'
                        : `eSewa did not confirm: ${r.outcome}`,
                  )
                }
              >
                Re-verify with eSewa
              </Button>
            )}
            {can('refunds.review') && online - refunded > 0 && !openRefund && (
              <Button variant="primary" onClick={() => setRefunding(true)}>
                Request refund
              </Button>
            )}
          </>
        }
      />
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="stack">
          <Card title="Reservation">
            <dl className="kv">
              <dt>Customer</dt>
              <dd>
                {can('users.view') ? (
                  <Link href={`/users/${b.user.id}`}>{b.user.name}</Link>
                ) : (
                  b.user.name
                )}{' '}
                <span className="muted num">· {b.user.phone}</span>
              </dd>
              <dt>Venue</dt>
              <dd>
                {can('venues.view') ? (
                  <Link href={`/venues/${b.venue.id}`}>{b.venue.name}</Link>
                ) : (
                  b.venue.name
                )}
                , {b.venue.city}
              </dd>
              <dt>Time</dt>
              <dd>
                {when(b.startsAt)} –{' '}
                {new Date(b.endsAt).toLocaleTimeString('en-GB', {
                  timeZone: 'Asia/Kathmandu',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </dd>
              <dt>Hours booked</dt>
              <dd>{b.hours.length || 1}</dd>
              {b.equipment.length > 0 && (
                <>
                  <dt>Equipment</dt>
                  <dd>
                    {b.equipment
                      .map(
                        (e) => `${e.quantity}× ${e.equipment.name}${e.size ? ` (${e.size})` : ''}`,
                      )
                      .join(', ')}
                  </dd>
                </>
              )}
              <dt>Created</dt>
              <dd>{when(b.createdAt)}</dd>
              <dt>Confirmed</dt>
              <dd>{when(b.confirmedAt)}</dd>
              {b.status === 'PAYMENT_PENDING' && (
                <>
                  <dt>Hold expires</dt>
                  <dd>{when(b.expiresAt)}</dd>
                </>
              )}
            </dl>
          </Card>
          <Card title="Money">
            <dl className="kv num">
              <dt>Court</dt>
              <dd>{money(b.courtTotal)}</dd>
              <dt>Equipment</dt>
              <dd>{money(b.equipmentTotal)}</dd>
              {b.discount > 0 && (
                <>
                  <dt>Offer {b.offer?.code}</dt>
                  <dd>
                    −{money(b.discount)}{' '}
                    <span className="muted small">
                      funded by {b.discountFundedBy === 'PLATFORM' ? 'Kheldim' : 'the venue'}
                    </span>
                  </dd>
                </>
              )}
              <dt>
                <strong>Booking value (GMV)</strong>
              </dt>
              <dd>
                <strong>{money(b.total)}</strong>
              </dd>
              <dt>Advance paid online</dt>
              <dd>{money(b.advance)}</dd>
              <dt>Due at venue</dt>
              <dd>{money(b.remaining)}</dd>
              <dt>Kheldim commission</dt>
              <dd>
                {money(b.commission)}
                {b.commission < 0 && (
                  <span className="muted small"> (Kheldim subsidises this booking)</span>
                )}
              </dd>
              <dt>Venue share</dt>
              <dd>{money(b.total - b.commission)}</dd>
              {refunded > 0 && (
                <>
                  <dt>Refunded</dt>
                  <dd>{money(refunded)}</dd>
                </>
              )}
            </dl>
          </Card>
        </div>
        <div className="stack">
          <Card title="Payment">
            {b.payment ? (
              <dl className="kv">
                <dt>Method</dt>
                <dd>
                  {b.payment.provider === 'cash'
                    ? 'Cash at venue (walk-in)'
                    : b.payment.provider === 'esewa-sdk'
                      ? 'eSewa app'
                      : 'eSewa web'}
                </dd>
                <dt>Status</dt>
                <dd>
                  <StatusBadge status={b.payment.status} />
                </dd>
                <dt>Amount</dt>
                <dd className="num">{money(b.payment.amount, true)}</dd>
                <dt>Transaction ID</dt>
                <dd>
                  <span className="code">{b.payment.transactionUuid}</span>
                </dd>
                <dt>eSewa reference</dt>
                <dd>
                  {b.payment.providerReference ? (
                    <span className="code">{b.payment.providerReference}</span>
                  ) : (
                    '—'
                  )}
                </dd>
                <dt>Verified</dt>
                <dd>{when(b.payment.verifiedAt)}</dd>
              </dl>
            ) : (
              <p className="muted">The customer has not started payment.</p>
            )}
            <p className="small muted" style={{ marginTop: 10 }}>
              Payments are confirmed only by eSewa’s verification. Staff cannot mark a payment as
              paid.
            </p>
          </Card>
          {b.refundRequests.length > 0 && (
            <Card title="Refunds">
              <div className="stack" style={{ gap: 10 }}>
                {b.refundRequests.map((r) => (
                  <div key={r.id} className="spread">
                    <span>
                      <StatusBadge status={r.status} />{' '}
                      <span className="num">{money(r.amount)}</span>
                      <div className="small muted">{r.reason}</div>
                    </span>
                    <span className="small muted">{when(r.createdAt)}</span>
                  </div>
                ))}
                <Link href="/refunds" className="small">
                  Open refund queue
                </Link>
              </div>
            </Card>
          )}
          <Card title="History">
            {b.history.length ? (
              <ol className="stack" style={{ gap: 8, margin: 0, paddingLeft: 18 }}>
                {b.history.map((h) => (
                  <li key={h.id} className="small">
                    <strong>{titleCase(h.action.replace(/\./g, '_'))}</strong>{' '}
                    <span className="muted">
                      · {h.actorType} · {when(h.createdAt)}
                    </span>
                    {h.reason && <div className="muted">“{h.reason}”</div>}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">No recorded events.</p>
            )}
          </Card>
        </div>
      </div>
      {refunding && (
        <RefundDialog
          bookingId={b.id}
          max={online - refunded}
          onClose={() => setRefunding(false)}
          onDone={() => {
            setRefunding(false);
            toast('Refund requested. A second staff member must approve it.');
          }}
        />
      )}
    </>
  );
}

function RefundDialog({
  bookingId,
  max,
  onClose,
  onDone,
}: {
  bookingId: string;
  max: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const { run, busy } = useAction();
  const [amount, setAmount] = useState(String(max / 100));
  const [reason, setReason] = useState('');
  const paisa = Math.round(Number(amount) * 100);
  return (
    <Dialog
      title="Request a refund"
      description={`Up to ${money(max, true)} was paid online and can be refunded. Another staff member with approval rights must approve it, then the refund is made in the eSewa merchant portal.`}
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!(paisa > 0 && paisa <= max) || reason.trim().length < 3}
            onClick={async () => {
              if (await run(() => api('refunds', { body: { bookingId, amount: paisa, reason } })))
                onDone();
            }}
          >
            Request refund
          </Button>
        </>
      }
    >
      <Field label="Amount (NPR)">
        <input
          className="input num"
          type="number"
          min={1}
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </Field>
      <Field label="Reason (kept in the audit log)">
        <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Dialog>
  );
}
