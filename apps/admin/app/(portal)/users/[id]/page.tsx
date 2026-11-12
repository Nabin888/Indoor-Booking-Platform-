'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { use } from 'react';
import { api } from '@/lib/client';
import { day, money, when } from '@/lib/format';
import { useAction, usePortal } from '@/components/providers';
import { Button, Card, ErrorState, LoadingRows, PageHeader, StatusBadge } from '@/components/ui';

type Customer = {
  id: string;
  name: string;
  phone: string;
  role: string;
  createdAt: string;
  phoneVerifiedAt: string | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  marketingPushOptOut: boolean;
  activePushDevices: number;
  venues: { id: string; name: string; status: string }[];
  teams: { id: string; name: string; sportId: string; captain: boolean }[];
  bookings: {
    id: string;
    code: string;
    venueName: string;
    startsAt: string;
    status: string;
    total: number;
  }[];
};

export default function CustomerDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can, confirm } = usePortal();
  const { run, busy } = useAction();
  const customer = useQuery({
    queryKey: ['user', id],
    queryFn: () => api<Customer>(`users/${id}`),
  });
  if (customer.error)
    return (
      <Card>
        <ErrorState error={customer.error} retry={() => customer.refetch()} />
      </Card>
    );
  if (!customer.data)
    return (
      <Card>
        <LoadingRows rows={8} />
      </Card>
    );
  const u = customer.data;
  async function toggle() {
    const suspend = !u.suspendedAt;
    const answer = await confirm({
      title: suspend ? `Suspend ${u.name}?` : `Reactivate ${u.name}?`,
      description: suspend
        ? 'They are signed out everywhere immediately, cannot sign in or book, and stop receiving pushes. Existing bookings are not cancelled.'
        : 'They can sign in and book again.',
      confirmLabel: suspend ? 'Suspend account' : 'Reactivate account',
      danger: suspend,
      reason: 'required',
    });
    if (answer)
      await run(
        () =>
          api(`users/${u.id}/${suspend ? 'suspend' : 'reactivate'}`, {
            body: { reason: answer.reason },
          }),
        suspend ? 'Account suspended' : 'Account reactivated',
      );
  }
  return (
    <>
      <PageHeader
        title={u.name}
        description={
          <span className="row">
            <StatusBadge status={u.suspendedAt ? 'SUSPENDED' : 'ACTIVE'} />{' '}
            <span className="num">{u.phone}</span> ·{' '}
            {u.role === 'VENUE_OWNER' ? 'Venue owner' : 'Player'}
          </span>
        }
        actions={
          can('users.manage') && (
            <Button variant={u.suspendedAt ? 'primary' : 'danger'} busy={busy} onClick={toggle}>
              {u.suspendedAt ? 'Reactivate' : 'Suspend account'}
            </Button>
          )
        }
      />
      {u.suspendedAt && (
        <div className="alert danger" style={{ marginBottom: 16 }}>
          Suspended {when(u.suspendedAt)}
          {u.suspensionReason ? ` · “${u.suspensionReason}”` : ''}
        </div>
      )}
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <Card title="Account">
          <dl className="kv">
            <dt>Joined</dt>
            <dd>{day(u.createdAt)}</dd>
            <dt>Phone verified</dt>
            <dd>{when(u.phoneVerifiedAt)}</dd>
            <dt>Push devices</dt>
            <dd>{u.activePushDevices} active</dd>
            <dt>Marketing pushes</dt>
            <dd>{u.marketingPushOptOut ? 'Opted out' : 'Allowed'}</dd>
            <dt>Teams</dt>
            <dd>
              {u.teams.length
                ? u.teams.map((t) => `${t.name}${t.captain ? ' (captain)' : ''}`).join(', ')
                : '—'}
            </dd>
            {u.venues.length > 0 && (
              <>
                <dt>Venues</dt>
                <dd>
                  {u.venues.map((v) => (
                    <div key={v.id}>
                      <Link href={`/venues/${v.id}`}>{v.name}</Link>{' '}
                      <StatusBadge status={v.status} />
                    </div>
                  ))}
                </dd>
              </>
            )}
          </dl>
        </Card>
        <Card title={`Recent bookings (${u.bookings.length})`} pad={false}>
          {u.bookings.length ? (
            <table className="data">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Venue</th>
                  <th>Plays at</th>
                  <th>Status</th>
                  <th className="right">Total</th>
                </tr>
              </thead>
              <tbody>
                {u.bookings.map((b) => (
                  <tr key={b.id}>
                    <td>
                      {can('bookings.view') ? (
                        <Link className="code" href={`/bookings/${b.id}`}>
                          {b.code}
                        </Link>
                      ) : (
                        <span className="code">{b.code}</span>
                      )}
                    </td>
                    <td>{b.venueName}</td>
                    <td>{when(b.startsAt)}</td>
                    <td>
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="right num">{money(b.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="card-pad muted">No bookings yet.</div>
          )}
        </Card>
      </div>
    </>
  );
}
