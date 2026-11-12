'use client';
import { useQuery } from '@tanstack/react-query';
import { use, useState } from 'react';
import { api } from '@/lib/client';
import { count, when } from '@/lib/format';
import { useAction, usePortal } from '@/components/providers';
import {
  Button,
  Card,
  Dialog,
  ErrorState,
  Field,
  LoadingRows,
  PageHeader,
  Stat,
  StatusBadge,
} from '@/components/ui';
import { CampaignEditor, type Audience } from '@/components/campaign-editor';

type Detail = {
  campaign: {
    id: string;
    name: string;
    title: string;
    body: string;
    link: string | null;
    imageUrl: string | null;
    audience: Audience;
    status: string;
    scheduledAt: string | null;
    audienceSize: number | null;
    createdById: string;
    approvedAt: string | null;
    startedAt: string | null;
    completedAt: string | null;
    cancelledAt: string | null;
    lastError: string | null;
  };
  stats: { recipients: number; outbox: Record<string, number>; devices: Record<string, number> };
  providerEnabled: boolean;
};

export default function CampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can, admin, confirm } = usePortal();
  const { run, busy } = useAction();
  const [editing, setEditing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [approving, setApproving] = useState(false);
  const data = useQuery({
    queryKey: ['campaign', id],
    queryFn: () => api<Detail>(`campaigns/${id}`),
    refetchInterval: (q) =>
      q.state.data?.campaign.status === 'SENDING' || q.state.data?.campaign.status === 'SENT'
        ? 15000
        : false,
  });
  if (data.error)
    return (
      <Card>
        <ErrorState error={data.error} retry={() => data.refetch()} />
      </Card>
    );
  if (!data.data)
    return (
      <Card>
        <LoadingRows rows={8} />
      </Card>
    );
  const { campaign: c, stats, providerEnabled } = data.data;
  const o = stats.outbox;
  const d = stats.devices;
  async function cancel() {
    const answer = await confirm({
      title: `Cancel “${c.name}”?`,
      description:
        c.status === 'SENDING' || c.status === 'SENT'
          ? 'Notifications not yet handed to Firebase are stopped. Ones already accepted cannot be recalled.'
          : 'The campaign will not be sent.',
      confirmLabel: 'Cancel campaign',
      danger: true,
      reason: 'required',
    });
    if (answer)
      await run(
        () => api(`campaigns/${c.id}/cancel`, { body: { reason: answer.reason } }),
        'Campaign cancelled',
      );
  }
  return (
    <>
      <PageHeader
        title={c.name}
        description={
          <span className="row">
            <StatusBadge status={c.status} />{' '}
            {c.scheduledAt ? `Send time ${when(c.scheduledAt)}` : 'Not scheduled'}
          </span>
        }
        actions={
          <>
            {c.status === 'DRAFT' && can('campaigns.create') && (
              <Button onClick={() => setEditing(true)}>Edit</Button>
            )}
            {['DRAFT', 'PENDING_APPROVAL'].includes(c.status) && can('campaigns.create') && (
              <Button onClick={() => setTesting(true)}>Send test</Button>
            )}
            {c.status === 'DRAFT' && can('campaigns.create') && (
              <Button
                variant="primary"
                busy={busy}
                onClick={() =>
                  run(
                    () => api(`campaigns/${c.id}/submit`, { method: 'POST' }),
                    'Submitted for approval',
                  )
                }
              >
                Submit for approval
              </Button>
            )}
            {c.status === 'PENDING_APPROVAL' && can('campaigns.publish') && (
              <Button variant="primary" onClick={() => setApproving(true)}>
                Approve and schedule
              </Button>
            )}
            {!['CANCELLED', 'FAILED'].includes(c.status) && can('campaigns.publish') && (
              <Button variant="danger" busy={busy} onClick={cancel}>
                Cancel
              </Button>
            )}
          </>
        }
      />
      {!providerEnabled && (
        <div className="alert warn" style={{ marginBottom: 16 }}>
          Push delivery (Firebase) is disabled on this server. Campaigns queue normally but nothing
          reaches phones until FCM_ENABLED is turned on.
        </div>
      )}
      {c.lastError && (
        <div className="alert" style={{ marginBottom: 16 }}>
          {c.lastError}
        </div>
      )}
      <div className="grid-4" style={{ marginBottom: 16 }}>
        <Stat
          label="Recipients queued"
          value={count(stats.recipients)}
          hint={
            c.audienceSize !== null ? `Audience at approval: ${count(c.audienceSize)}` : undefined
          }
        />
        <Stat
          label="Accepted by Firebase"
          value={count(o.DELIVERED ?? 0)}
          hint={`${count(d.DELIVERED ?? 0)} devices`}
        />
        <Stat label="Still queued" value={count((o.PENDING ?? 0) + (o.PROCESSING ?? 0))} />
        <Stat
          label="Not delivered"
          value={count(
            (o.NO_DEVICES ?? 0) +
              (o.FAILED ?? 0) +
              (o.EXPIRED ?? 0) +
              (o.OPTED_OUT ?? 0) +
              (o.CANCELLED ?? 0),
          )}
          hint={`${count(o.NO_DEVICES ?? 0)} no device · ${count(o.FAILED ?? 0)} failed · ${count(d.INVALID ?? 0)} stale tokens removed`}
        />
      </div>
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <Card title="Message">
          <dl className="kv">
            <dt>Title</dt>
            <dd>
              <strong>{c.title}</strong>
            </dd>
            <dt>Message</dt>
            <dd>{c.body}</dd>
            <dt>Opens</dt>
            <dd>{c.link ? <span className="code">{c.link}</span> : 'App home'}</dd>
            <dt>Image</dt>
            <dd>
              {c.imageUrl ? (
                <a href={c.imageUrl} target="_blank" rel="noreferrer noopener">
                  Open
                </a>
              ) : (
                'None'
              )}
            </dd>
            <dt>Audience</dt>
            <dd>
              <span className="code">{JSON.stringify(c.audience)}</span>
            </dd>
          </dl>
        </Card>
        <Card title="Timeline">
          <dl className="kv">
            <dt>Approved</dt>
            <dd>{when(c.approvedAt)}</dd>
            <dt>Started sending</dt>
            <dd>{when(c.startedAt)}</dd>
            <dt>Queued for all</dt>
            <dd>{when(c.completedAt)}</dd>
            <dt>Cancelled</dt>
            <dd>{when(c.cancelledAt)}</dd>
          </dl>
          <p className="small muted" style={{ marginTop: 10 }}>
            “Accepted by Firebase” means Firebase took the message for delivery. Phones that are
            off, offline or have notifications disabled may never display it.
          </p>
        </Card>
      </div>
      {editing && <CampaignEditor campaign={c} onClose={() => setEditing(false)} />}
      {testing && <TestDialog id={c.id} onClose={() => setTesting(false)} />}
      {approving && (
        <ApproveDialog
          id={c.id}
          selfCreated={c.createdById === admin.id}
          onClose={() => setApproving(false)}
        />
      )}
    </>
  );
}

function TestDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { run, busy } = useAction();
  const [phone, setPhone] = useState('');
  return (
    <Dialog
      title="Send a test notification"
      description="Sends only to the Kheldim account with this phone number (for example your own player account). Tests are marked [Test]."
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Close
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={phone.trim().length < 10}
            onClick={async () => {
              await run(
                () =>
                  api<{ activeDevices: number; providerEnabled: boolean }>(`campaigns/${id}/test`, {
                    body: { phone },
                  }),
                (r) =>
                  r.providerEnabled
                    ? `Test queued for ${r.activeDevices} device(s)`
                    : 'Test queued, but push delivery is disabled on this server',
              );
            }}
          >
            Send test
          </Button>
        </>
      }
    >
      <Field label="Phone number of a Kheldim account">
        <input
          className="input num"
          placeholder="98XXXXXXXX"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
      </Field>
    </Dialog>
  );
}

function ApproveDialog({
  id,
  selfCreated,
  onClose,
}: {
  id: string;
  selfCreated: boolean;
  onClose: () => void;
}) {
  const { run, busy } = useAction();
  const [when, setWhen] = useState('');
  const [duplicate, setDuplicate] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <Dialog
      title="Approve and schedule"
      description={
        selfCreated
          ? 'You created this campaign. If its audience is above the four-eyes limit, another staff member must approve it.'
          : 'Once scheduled, it is sent automatically at the chosen time, exactly once.'
      }
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={duplicate && reason.trim().length < 3}
            onClick={async () => {
              const ok = await run(
                () =>
                  api(`campaigns/${id}/approve`, {
                    body: {
                      scheduledAt: when ? new Date(when).toISOString() : null,
                      allowDuplicate: duplicate,
                      ...(reason ? { reason } : {}),
                    },
                  }),
                when ? 'Campaign scheduled' : 'Campaign approved; sending starts within a minute',
              );
              if (ok) onClose();
            }}
          >
            {when ? 'Schedule' : 'Send now'}
          </Button>
        </>
      }
    >
      <Field label="Send at (your local time)" hint="Leave blank to send now">
        <input
          className="input"
          type="datetime-local"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
        />
      </Field>
      <label className="check">
        <input
          type="checkbox"
          checked={duplicate}
          onChange={(e) => setDuplicate(e.target.checked)}
        />{' '}
        Send even if an identical campaign went out in the last 24 hours
      </label>
      {duplicate && (
        <Field label="Why is a repeat needed?">
          <textarea
            className="textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      )}
    </Dialog>
  );
}
