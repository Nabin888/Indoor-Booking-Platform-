'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { use, useState } from 'react';
import type { Permission } from '@kheldim/domain';
import { api, download } from '@/lib/client';
import { day, money, titleCase, when } from '@/lib/format';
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

type Venue = {
  id: string;
  name: string;
  location: string;
  city: string;
  latitude: number;
  longitude: number;
  image: string;
  amenities: string[];
  featured: boolean;
  cancellationHours: number;
  status: string;
  statusReason: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  openingHour: number | null;
  closingHour: number | null;
  application: Record<string, string> | null;
  owner: { id: string; name: string; phone: string; role: string };
  courts: {
    id: string;
    name: string;
    format: string;
    basePrice: number;
    active: boolean;
    sport: { name: string };
  }[];
  documents: {
    id: string;
    kind: string;
    fileName: string;
    mimeType: string;
    size: number;
    createdAt: string;
  }[];
  reviews: {
    id: string;
    actorName: string;
    fromStatus: string | null;
    toStatus: string;
    reason: string | null;
    createdAt: string;
  }[];
  upcomingConfirmedBookings: number;
};
type Action = {
  key: 'start-review' | 'request-changes' | 'approve' | 'reject' | 'suspend' | 'reactivate';
  label: string;
  from: string[];
  permission: Permission;
  variant: 'primary' | 'danger' | 'default';
  reason: 'required' | 'optional' | null;
  confirm?: (v: Venue) => string;
};
const ACTIONS: Action[] = [
  {
    key: 'start-review',
    label: 'Start review',
    from: ['SUBMITTED'],
    permission: 'venues.review',
    variant: 'default',
    reason: null,
  },
  {
    key: 'request-changes',
    label: 'Request changes',
    from: ['SUBMITTED', 'UNDER_REVIEW'],
    permission: 'venues.review',
    variant: 'default',
    reason: 'required',
    confirm: () =>
      'The owner is notified and can edit and resubmit. Tell them exactly what to fix.',
  },
  {
    key: 'reject',
    label: 'Reject',
    from: ['SUBMITTED', 'UNDER_REVIEW'],
    permission: 'venues.approve',
    variant: 'danger',
    reason: 'required',
    confirm: () => 'The owner is notified. A rejected application cannot be resubmitted.',
  },
  {
    key: 'approve',
    label: 'Approve and publish',
    from: ['SUBMITTED', 'UNDER_REVIEW'],
    permission: 'venues.approve',
    variant: 'primary',
    reason: 'optional',
    confirm: (v) =>
      `${v.name} becomes visible to players and bookable. Slots are generated from ${hour(v.openingHour)} to ${hour(v.closingHour)} for the next 14 days.`,
  },
  {
    key: 'suspend',
    label: 'Suspend',
    from: ['APPROVED'],
    permission: 'venues.suspend',
    variant: 'danger',
    reason: 'required',
    confirm: (v) =>
      `New bookings stop immediately and the venue disappears from the app. ${v.upcomingConfirmedBookings} already-confirmed upcoming bookings are not cancelled; contact those players if needed.`,
  },
  {
    key: 'reactivate',
    label: 'Reactivate',
    from: ['SUSPENDED'],
    permission: 'venues.suspend',
    variant: 'primary',
    reason: 'required',
    confirm: () => 'The venue becomes visible and bookable again.',
  },
];
const hour = (h: number | null) => (h === null ? '—' : `${String(h).padStart(2, '0')}:00`);
const DETAIL_LABELS: Record<string, string> = {
  businessName: 'Business name',
  contactName: 'Contact person',
  contactPhone: 'Contact phone',
  contactEmail: 'Contact email',
  registrationNumber: 'Registration no.',
  panNumber: 'PAN / VAT',
  address: 'Business address',
  settlementMethod: 'Settlement method',
  settlementAccountName: 'Settlement account name',
  settlementAccountLast4: 'Account (last 4)',
};

export default function VenueDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can, confirm, toast } = usePortal();
  const { run, busy } = useAction();
  const [editing, setEditing] = useState(false);
  const venue = useQuery({
    queryKey: ['venue', id],
    queryFn: () => api<Venue>(`venues/${encodeURIComponent(id)}`),
  });
  if (venue.error)
    return (
      <Card>
        <ErrorState error={venue.error} retry={() => venue.refetch()} />
      </Card>
    );
  if (!venue.data)
    return (
      <Card>
        <LoadingRows rows={8} />
      </Card>
    );
  const v = venue.data;
  const available = ACTIONS.filter((a) => a.from.includes(v.status) && can(a.permission));
  async function act(action: Action) {
    const answer =
      action.reason || action.confirm
        ? await confirm({
            title: `${action.label}: ${v.name}`,
            description: action.confirm?.(v),
            confirmLabel: action.label,
            danger: action.variant === 'danger',
            reason: action.reason ?? undefined,
          })
        : { reason: '' };
    if (!answer) return;
    await run(
      () =>
        api(`venues/${encodeURIComponent(v.id)}/${action.key}`, {
          body: answer.reason ? { reason: answer.reason } : {},
        }),
      `${v.name}: ${action.label.toLowerCase()} done`,
    );
  }
  return (
    <>
      <PageHeader
        title={v.name}
        description={
          <span className="row">
            <StatusBadge status={v.status} label={v.status === 'APPROVED' ? 'Live' : undefined} />{' '}
            {v.location}, {v.city}
          </span>
        }
        actions={
          <>
            {can('venues.review') && <Button onClick={() => setEditing(true)}>Edit listing</Button>}
            {available.map((a) => (
              <Button key={a.key} variant={a.variant} busy={busy} onClick={() => act(a)}>
                {a.label}
              </Button>
            ))}
          </>
        }
      />
      {v.statusReason && (
        <div
          className={[
            'alert',
            v.status === 'REJECTED' || v.status === 'SUSPENDED' ? 'danger' : 'warn',
          ].join(' ')}
          style={{ marginBottom: 16 }}
        >
          <strong>Latest decision note:</strong> {v.statusReason}
        </div>
      )}
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="stack">
          <Card title="Listing">
            <dl className="kv">
              <dt>Owner</dt>
              <dd>
                {can('users.view') ? (
                  <Link href={`/users/${v.owner.id}`}>{v.owner.name}</Link>
                ) : (
                  v.owner.name
                )}{' '}
                <span className="muted num">· {v.owner.phone}</span>
              </dd>
              <dt>Opening hours</dt>
              <dd>
                {v.openingHour === null ? (
                  <span className="muted">Not set — slots are not generated automatically</span>
                ) : (
                  `${hour(v.openingHour)} – ${hour(v.closingHour)} (Nepal time)`
                )}
              </dd>
              <dt>Coordinates</dt>
              <dd className="num">
                {v.latitude.toFixed(5)}, {v.longitude.toFixed(5)} ·{' '}
                <a
                  href={`https://www.openstreetmap.org/?mlat=${v.latitude}&mlon=${v.longitude}#map=17/${v.latitude}/${v.longitude}`}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  View map
                </a>
              </dd>
              <dt>Cancellation notice</dt>
              <dd>{v.cancellationHours} hours</dd>
              <dt>Amenities</dt>
              <dd>{v.amenities.length ? v.amenities.join(', ') : '—'}</dd>
              <dt>Featured</dt>
              <dd>{v.featured ? 'Yes' : 'No'}</dd>
              <dt>Cover image</dt>
              <dd>
                {v.image ? (
                  <a href={v.image} target="_blank" rel="noreferrer noopener">
                    Open image
                  </a>
                ) : (
                  'None yet'
                )}
              </dd>
              <dt>Submitted</dt>
              <dd>{when(v.submittedAt)}</dd>
              <dt>Last reviewed</dt>
              <dd>{when(v.reviewedAt)}</dd>
            </dl>
          </Card>
          <Card title="Application details">
            {v.application ? (
              <dl className="kv">
                {Object.entries(DETAIL_LABELS).map(([key, label]) => (
                  <div key={key} style={{ display: 'contents' }}>
                    <dt>{label}</dt>
                    <dd>
                      {key === 'settlementMethod'
                        ? ((
                            { ESEWA: 'eSewa wallet', BANK: 'Bank account' } as Record<
                              string,
                              string
                            >
                          )[v.application?.[key] ?? ''] ?? '—')
                        : v.application?.[key] || '—'}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="muted">
                No application details recorded (onboarded before verification existed).
              </p>
            )}
            <p className="small muted" style={{ marginTop: 10 }}>
              Only the last four digits of the settlement account are stored. Verify full details
              with the owner before the first payout.
            </p>
          </Card>
          <Card title={`Courts (${v.courts.length})`} pad={false}>
            <table className="data">
              <thead>
                <tr>
                  <th>Court</th>
                  <th>Sport</th>
                  <th>Format</th>
                  <th className="right">Base price / hour</th>
                  <th>Active</th>
                </tr>
              </thead>
              <tbody>
                {v.courts.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>{c.sport.name}</td>
                    <td>{c.format}</td>
                    <td className="right num">{money(c.basePrice)}</td>
                    <td>{c.active ? 'Yes' : 'No'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
        <div className="stack">
          <Card title={`Verification documents (${v.documents.length})`} pad={false}>
            {v.documents.length ? (
              <table className="data">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>File</th>
                    <th className="right">Size</th>
                    <th>Uploaded</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {v.documents.map((d) => (
                    <tr key={d.id}>
                      <td>{titleCase(d.kind)}</td>
                      <td style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {d.fileName}
                      </td>
                      <td className="right num">{(d.size / 1024).toFixed(0)} KB</td>
                      <td>{day(d.createdAt)}</td>
                      <td className="right">
                        {can('venues.documents.view') ? (
                          <Button
                            size="sm"
                            icon="download"
                            onClick={() =>
                              download(
                                `venues/${encodeURIComponent(v.id)}/documents/${d.id}`,
                              ).catch((e) => toast(e.message, 'error'))
                            }
                          >
                            Open
                          </Button>
                        ) : (
                          <span className="small muted">Restricted</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="card-pad muted">No documents uploaded.</div>
            )}
            <div className="card-pad small muted" style={{ borderTop: '1px solid var(--border)' }}>
              Every document opened is recorded in the audit log.
            </div>
          </Card>
          <Card title="Review history">
            {v.reviews.length ? (
              <ol className="stack" style={{ gap: 12, margin: 0, paddingLeft: 18 }}>
                {v.reviews.map((r) => (
                  <li key={r.id}>
                    <div className="row" style={{ gap: 6 }}>
                      {r.fromStatus && (
                        <>
                          <StatusBadge status={r.fromStatus} />
                          <span className="muted">→</span>
                        </>
                      )}
                      <StatusBadge status={r.toStatus} />
                    </div>
                    <div className="small" style={{ marginTop: 4 }}>
                      {r.actorName} · {when(r.createdAt)}
                    </div>
                    {r.reason && (
                      <div className="small muted" style={{ marginTop: 2 }}>
                        “{r.reason}”
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">No review activity yet.</p>
            )}
          </Card>
        </div>
      </div>
      {editing && <EditListing venue={v} onClose={() => setEditing(false)} />}
    </>
  );
}

function EditListing({ venue, onClose }: { venue: Venue; onClose: () => void }) {
  const { run, busy } = useAction();
  const [form, setForm] = useState({
    name: venue.name,
    location: venue.location,
    city: venue.city,
    image: venue.image,
    amenities: venue.amenities.join(', '),
    cancellationHours: venue.cancellationHours,
    openingHour: venue.openingHour ?? 6,
    closingHour: venue.closingHour ?? 22,
    featured: venue.featured,
    reason: '',
  });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  async function save() {
    const result = await run(
      () =>
        api(`venues/${encodeURIComponent(venue.id)}`, {
          method: 'PATCH',
          body: {
            name: form.name,
            location: form.location,
            city: form.city,
            image: form.image,
            amenities: form.amenities
              .split(',')
              .map((a) => a.trim())
              .filter(Boolean),
            cancellationHours: Number(form.cancellationHours),
            openingHour: Number(form.openingHour),
            closingHour: Number(form.closingHour),
            featured: form.featured,
            reason: form.reason,
          },
        }),
      'Listing updated',
    );
    if (result) onClose();
  }
  return (
    <Dialog
      wide
      title="Edit listing"
      description="Changes apply immediately for live venues and are recorded with your reason."
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={form.reason.trim().length < 3}
            onClick={save}
          >
            Save changes
          </Button>
        </>
      }
    >
      <div className="grid-2">
        <Field label="Venue name">
          <input
            className="input"
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
          />
        </Field>
        <Field label="City">
          <input
            className="input"
            value={form.city}
            onChange={(e) => set('city', e.target.value)}
          />
        </Field>
      </div>
      <Field label="Location / area">
        <input
          className="input"
          value={form.location}
          onChange={(e) => set('location', e.target.value)}
        />
      </Field>
      <Field label="Cover image URL" hint="https:// only">
        <input
          className="input"
          value={form.image}
          onChange={(e) => set('image', e.target.value)}
        />
      </Field>
      <Field label="Amenities" hint="Comma separated, e.g. Parking, Showers, Cafe">
        <input
          className="input"
          value={form.amenities}
          onChange={(e) => set('amenities', e.target.value)}
        />
      </Field>
      <div className="grid-3">
        <Field label="Opens (hour)">
          <input
            className="input num"
            type="number"
            min={0}
            max={23}
            value={form.openingHour}
            onChange={(e) => set('openingHour', Number(e.target.value))}
          />
        </Field>
        <Field label="Closes (hour)">
          <input
            className="input num"
            type="number"
            min={1}
            max={24}
            value={form.closingHour}
            onChange={(e) => set('closingHour', Number(e.target.value))}
          />
        </Field>
        <Field label="Cancellation notice (h)">
          <input
            className="input num"
            type="number"
            min={0}
            max={168}
            value={form.cancellationHours}
            onChange={(e) => set('cancellationHours', Number(e.target.value))}
          />
        </Field>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={form.featured}
          onChange={(e) => set('featured', e.target.checked)}
        />{' '}
        Feature on the home screen
      </label>
      <Field label="Reason for the change (kept in the audit log)">
        <textarea
          className="textarea"
          value={form.reason}
          onChange={(e) => set('reason', e.target.value)}
        />
      </Field>
    </Dialog>
  );
}
