'use client';
import { useQuery } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { api, query } from '@/lib/client';
import { when } from '@/lib/format';
import { Button, Card, Empty, ErrorState, LoadingRows, PageHeader, Pager } from '@/components/ui';

type Event = {
  id: string;
  actorType: string;
  actorId: string;
  actorName: string;
  actorEmail: string | null;
  action: string;
  entityType: string | null;
  entityId: string;
  before: unknown;
  after: unknown;
  reason: string | null;
  requestId: string | null;
  createdAt: string;
};
type Page = { total: number; page: number; pageSize: number; rows: Event[] };

export default function AuditPage() {
  const [f, setF] = useState({
    action: '',
    actorType: '',
    entityType: '',
    entityId: '',
    from: '',
    to: '',
  });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['audit', f, page],
    queryFn: () => api<Page>(`audit${query({ ...f, page })}`),
    placeholderData: (p) => p,
  });
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => {
    setF((x) => ({ ...x, [key]: e.target.value }));
    setPage(1);
  };
  return (
    <>
      <PageHeader
        title="Audit logs"
        description="Append-only record of staff, system and payment actions. Entries cannot be edited or deleted from any application screen."
      />
      <Card pad={false}>
        <div className="toolbar">
          <input
            className="input"
            placeholder="Action starts with… e.g. venue."
            aria-label="Action"
            value={f.action}
            onChange={set('action')}
          />
          <select
            className="select"
            aria-label="Actor type"
            value={f.actorType}
            onChange={set('actorType')}
          >
            <option value="">Any actor</option>
            <option value="admin">Staff</option>
            <option value="user">Customer or owner</option>
            <option value="system">System</option>
            <option value="payment-provider">Payment provider</option>
          </select>
          <select
            className="select"
            aria-label="Record type"
            value={f.entityType}
            onChange={set('entityType')}
          >
            <option value="">Any record</option>
            {[
              'AdminUser',
              'AdminSession',
              'Venue',
              'VenueDocument',
              'Booking',
              'RefundRequest',
              'Offer',
              'Announcement',
              'NotificationCampaign',
              'PlatformSetting',
              'User',
              'Export',
            ].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <input
            className="input"
            placeholder="Record ID"
            aria-label="Record ID"
            value={f.entityId}
            onChange={set('entityId')}
          />
          <input
            className="input"
            style={{ minWidth: 0, width: 150 }}
            type="date"
            aria-label="From"
            value={f.from}
            onChange={set('from')}
          />
          <input
            className="input"
            style={{ minWidth: 0, width: 150 }}
            type="date"
            aria-label="To"
            value={f.to}
            onChange={set('to')}
          />
        </div>
        {list.error ? (
          <ErrorState error={list.error} retry={() => list.refetch()} />
        ) : !list.data ? (
          <LoadingRows />
        ) : !list.data.rows.length ? (
          <Empty title="No matching events" />
        ) : (
          <div
            className={['table-wrap', list.isFetching && 'refetching'].filter(Boolean).join(' ')}
          >
            <table className="data">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Record</th>
                  <th>Reason</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.data.rows.map((e) => (
                  <Fragment key={e.id}>
                    <tr>
                      <td className="num small" style={{ whiteSpace: 'nowrap' }}>
                        {when(e.createdAt)}
                      </td>
                      <td>
                        <div>{e.actorName}</div>
                        {e.actorEmail && <div className="small muted">{e.actorEmail}</div>}
                      </td>
                      <td>
                        <span className="code">{e.action}</span>
                      </td>
                      <td className="small">
                        <div>{e.entityType ?? '—'}</div>
                        <div
                          className="muted"
                          style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' }}
                        >
                          {e.entityId}
                        </div>
                      </td>
                      <td className="small" style={{ maxWidth: 260 }}>
                        {e.reason ?? <span className="muted">—</span>}
                      </td>
                      <td className="right">
                        {(e.before !== null || e.after !== null) && (
                          <Button
                            size="sm"
                            aria-expanded={open === e.id}
                            onClick={() => setOpen(open === e.id ? null : e.id)}
                          >
                            {open === e.id ? 'Hide' : 'Changes'}
                          </Button>
                        )}
                      </td>
                    </tr>
                    {open === e.id && (
                      <tr>
                        <td colSpan={6} style={{ background: 'var(--surface-2)' }}>
                          <div className="grid-2">
                            <div>
                              <div className="small muted" style={{ marginBottom: 4 }}>
                                Before
                              </div>
                              <pre className="json">{JSON.stringify(e.before, null, 2) ?? '—'}</pre>
                            </div>
                            <div>
                              <div className="small muted" style={{ marginBottom: 4 }}>
                                After
                              </div>
                              <pre className="json">{JSON.stringify(e.after, null, 2) ?? '—'}</pre>
                            </div>
                          </div>
                          {e.requestId && (
                            <div className="small muted" style={{ marginTop: 6 }}>
                              Request ID <span className="code">{e.requestId}</span>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.data && (
          <Pager
            page={page}
            pageSize={list.data.pageSize}
            total={list.data.total}
            onPage={setPage}
          />
        )}
      </Card>
    </>
  );
}
