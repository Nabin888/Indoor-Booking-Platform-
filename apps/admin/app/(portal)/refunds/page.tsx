'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, query } from '@/lib/client';
import { ago, money, when } from '@/lib/format';
import { useAction, usePortal } from '@/components/providers';
import { DataTable } from '@/components/table';
import { Button, Dialog, Field, PageHeader, StatusBadge, Tabs } from '@/components/ui';

type Request = {
  id: string;
  bookingId: string;
  amount: number;
  reason: string;
  status: string;
  requestedById: string;
  requestedBy: string;
  reviewedBy: string | null;
  completedBy: string | null;
  reviewNote: string | null;
  providerReference: string | null;
  createdAt: string;
  completedAt: string | null;
  booking: {
    code: string;
    status: string;
    venue: { name: string };
    user: { name: string; phone: string };
  };
};
type Awaiting = {
  bookingId: string;
  code: string;
  venueName: string;
  customerName: string;
  customerPhone: string;
  createdAt: string;
  paid: number;
};
type Data = { requests: Request[]; awaitingRequest: Awaiting[] };

export default function RefundsPage() {
  const { can, admin, confirm } = usePortal();
  const { run, busy } = useAction();
  const [status, setStatus] = useState<'REQUESTED' | 'APPROVED' | 'COMPLETED' | 'REJECTED'>(
    'REQUESTED',
  );
  const [requesting, setRequesting] = useState<Awaiting | null>(null);
  const [completing, setCompleting] = useState<Request | null>(null);
  const data = useQuery({
    queryKey: ['refunds', status],
    queryFn: () => api<Data>(`refunds${query({ status })}`),
    placeholderData: (p) => p,
  });
  async function decide(r: Request, approve: boolean) {
    const answer = await confirm({
      title: `${approve ? 'Approve' : 'Reject'} refund of ${money(r.amount, true)}?`,
      description: approve
        ? 'After approval, send the money from the eSewa merchant portal and then record its reference here.'
        : 'The request is closed. The customer is not refunded.',
      confirmLabel: approve ? 'Approve' : 'Reject',
      danger: !approve,
      reason: approve ? 'optional' : 'required',
    });
    if (!answer) return;
    await run(
      () =>
        api(`refunds/${r.id}/${approve ? 'approve' : 'reject'}`, {
          body: answer.reason ? { note: answer.reason } : {},
        }),
      approve ? 'Refund approved' : 'Refund rejected',
    );
  }
  return (
    <>
      <PageHeader
        title="Refunds"
        description="Requested by one staff member, approved by another, then paid through the eSewa merchant portal and recorded with its reference. Nothing here moves money automatically."
      />
      {(data.data?.awaitingRequest.length ?? 0) > 0 && (
        <div style={{ marginBottom: 20 }}>
          <DataTable
            rows={data.data?.awaitingRequest}
            rowKey={(r) => r.bookingId}
            toolbar={<strong>Cancelled after payment — no refund request yet</strong>}
            columns={[
              {
                key: 'code',
                header: 'Booking',
                render: (r) => (
                  <Link className="code" href={`/bookings/${r.bookingId}`}>
                    {r.code}
                  </Link>
                ),
              },
              {
                key: 'customer',
                header: 'Customer',
                render: (r) => (
                  <div>
                    {r.customerName}
                    <div className="small muted num">{r.customerPhone}</div>
                  </div>
                ),
              },
              { key: 'venue', header: 'Venue', render: (r) => r.venueName },
              {
                key: 'paid',
                header: 'Paid online',
                align: 'right',
                render: (r) => <span className="num">{money(r.paid, true)}</span>,
              },
              {
                key: 'age',
                header: 'Waiting',
                render: (r) => <span className="muted">{ago(r.createdAt)}</span>,
              },
              {
                key: 'act',
                header: '',
                align: 'right',
                render: (r) =>
                  r.paid > 0 ? (
                    <Button size="sm" variant="primary" onClick={() => setRequesting(r)}>
                      Request refund
                    </Button>
                  ) : (
                    <span className="small muted">No online payment</span>
                  ),
              },
            ]}
          />
        </div>
      )}
      <div style={{ marginBottom: 12 }}>
        <Tabs
          value={status}
          onChange={setStatus}
          items={[
            { value: 'REQUESTED', label: 'Awaiting approval' },
            { value: 'APPROVED', label: 'Approved — to pay' },
            { value: 'COMPLETED', label: 'Completed' },
            { value: 'REJECTED', label: 'Rejected' },
          ]}
        />
      </div>
      <DataTable
        rows={data.data?.requests}
        loading={data.isLoading}
        refetching={data.isFetching && !data.isLoading}
        error={data.error}
        retry={() => data.refetch()}
        rowKey={(r) => r.id}
        empty={{ title: 'Nothing in this list' }}
        columns={[
          {
            key: 'booking',
            header: 'Booking',
            render: (r) => (
              <Link className="code" href={`/bookings/${r.bookingId}`}>
                {r.booking.code}
              </Link>
            ),
          },
          {
            key: 'customer',
            header: 'Customer',
            render: (r) => (
              <div>
                {r.booking.user.name}
                <div className="small muted">{r.booking.venue.name}</div>
              </div>
            ),
          },
          {
            key: 'amount',
            header: 'Amount',
            align: 'right',
            sort: (r) => r.amount,
            render: (r) => <strong className="num">{money(r.amount, true)}</strong>,
          },
          {
            key: 'reason',
            header: 'Reason',
            render: (r) => <span className="small">{r.reason}</span>,
          },
          {
            key: 'people',
            header: 'Requested / reviewed',
            render: (r) => (
              <span className="small">
                {r.requestedBy}
                {r.reviewedBy && (
                  <>
                    <br />
                    <span className="muted">
                      {r.status === 'REJECTED' ? 'Rejected' : 'Approved'} by {r.reviewedBy}
                    </span>
                  </>
                )}
              </span>
            ),
          },
          { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          {
            key: 'ref',
            header: 'eSewa refund ref.',
            optional: true,
            render: (r) =>
              r.providerReference ? <span className="code">{r.providerReference}</span> : '—',
          },
          {
            key: 'when',
            header: 'Created',
            sort: (r) => r.createdAt,
            render: (r) => <span className="muted small">{when(r.createdAt)}</span>,
          },
          {
            key: 'actions',
            header: '',
            align: 'right',
            render: (r) =>
              !can('refunds.approve') ? null : r.status === 'REQUESTED' ? (
                r.requestedById === admin.id ? (
                  <span className="small muted">Needs another approver</span>
                ) : (
                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                    <Button size="sm" busy={busy} onClick={() => decide(r, false)}>
                      Reject
                    </Button>
                    <Button size="sm" variant="primary" busy={busy} onClick={() => decide(r, true)}>
                      Approve
                    </Button>
                  </div>
                )
              ) : r.status === 'APPROVED' ? (
                <Button size="sm" variant="primary" onClick={() => setCompleting(r)}>
                  Record payout
                </Button>
              ) : null,
          },
        ]}
      />
      {requesting && <RequestDialog item={requesting} onClose={() => setRequesting(null)} />}
      {completing && <CompleteDialog item={completing} onClose={() => setCompleting(null)} />}
    </>
  );
}

function RequestDialog({ item, onClose }: { item: Awaiting; onClose: () => void }) {
  const { run, busy } = useAction();
  const [amount, setAmount] = useState(String(item.paid / 100));
  const [reason, setReason] = useState('Customer cancelled within the policy window');
  const paisa = Math.round(Number(amount) * 100);
  return (
    <Dialog
      title={`Refund for ${item.code}`}
      description={`${item.customerName} paid ${money(item.paid, true)} online.`}
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!(paisa > 0 && paisa <= item.paid) || reason.trim().length < 3}
            onClick={async () => {
              if (
                await run(
                  () =>
                    api('refunds', { body: { bookingId: item.bookingId, amount: paisa, reason } }),
                  'Refund requested',
                )
              )
                onClose();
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
      <Field label="Reason">
        <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Dialog>
  );
}

function CompleteDialog({ item, onClose }: { item: Request; onClose: () => void }) {
  const { run, busy } = useAction();
  const [reference, setReference] = useState('');
  return (
    <Dialog
      title={`Record refund payout · ${money(item.amount, true)}`}
      description="First send the refund in the eSewa merchant portal. Then paste the refund transaction reference here. The customer is notified and the booking is marked refunded."
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!/^[A-Za-z0-9_-]{4,100}$/.test(reference.trim())}
            onClick={async () => {
              if (
                await run(
                  () =>
                    api(`refunds/${item.id}/complete`, {
                      body: { providerReference: reference.trim() },
                    }),
                  'Refund recorded',
                )
              )
                onClose();
            }}
          >
            Record payout
          </Button>
        </>
      }
    >
      <Field label="eSewa refund reference" hint="Letters, numbers, dashes and underscores">
        <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} />
      </Field>
    </Dialog>
  );
}
