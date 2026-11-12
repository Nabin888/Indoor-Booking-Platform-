'use client';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { DEEP_LINK_EXAMPLES, parseDeepLink } from '@kheldim/domain';
import { api } from '@/lib/client';
import { count } from '@/lib/format';
import { useAction } from './providers';
import { Button, Dialog, Field } from './ui';

export type Audience =
  | { type: 'ALL' }
  | { type: 'CITY'; city: string }
  | { type: 'SPORT'; sportId: string }
  | { type: 'VENUE_OWNERS' }
  | { type: 'VENUE_CUSTOMERS'; venueId: string }
  | { type: 'NEW_USERS'; days: number }
  | { type: 'INACTIVE'; days: number }
  | { type: 'NO_BOOKINGS' };
const AUDIENCES: { type: Audience['type']; label: string }[] = [
  { type: 'ALL', label: 'All players' },
  { type: 'CITY', label: 'Players who booked in a city' },
  { type: 'SPORT', label: 'Players who booked a sport' },
  { type: 'VENUE_CUSTOMERS', label: 'Customers of one venue' },
  { type: 'NEW_USERS', label: 'New sign-ups' },
  { type: 'INACTIVE', label: 'Inactive players' },
  { type: 'NO_BOOKINGS', label: 'Players without a paid booking' },
  { type: 'VENUE_OWNERS', label: 'Venue owners' },
];

export function AudienceBuilder({
  value,
  onChange,
}: {
  value: Audience;
  onChange: (a: Audience) => void;
}) {
  const venues = useQuery({
    queryKey: ['catalog', 'venues'],
    queryFn: () => api<{ id: string; name: string }[]>('catalog/venues'),
  });
  const sports = useQuery({
    queryKey: ['catalog', 'sports'],
    queryFn: () => api<{ id: string; name: string }[]>('catalog/sports'),
  });
  const preview = useQuery({
    queryKey: ['audience-preview', JSON.stringify(value)],
    queryFn: () =>
      api<{ recipients: number; reachable: number; description: string }>('campaigns/preview', {
        body: { audience: value },
      }),
    enabled: valid(value),
  });
  function pick(type: Audience['type']) {
    const next: Audience =
      type === 'CITY'
        ? { type, city: 'Kathmandu' }
        : type === 'SPORT'
          ? { type, sportId: sports.data?.[0]?.id ?? 'futsal' }
          : type === 'VENUE_CUSTOMERS'
            ? { type, venueId: venues.data?.[0]?.id ?? '' }
            : type === 'NEW_USERS'
              ? { type, days: 7 }
              : type === 'INACTIVE'
                ? { type, days: 30 }
                : ({ type } as Audience);
    onChange(next);
  }
  return (
    <div className="stack" style={{ gap: 10 }}>
      <Field label="Who receives it">
        <select
          className="select"
          value={value.type}
          onChange={(e) => pick(e.target.value as Audience['type'])}
        >
          {AUDIENCES.map((a) => (
            <option key={a.type} value={a.type}>
              {a.label}
            </option>
          ))}
        </select>
      </Field>
      {value.type === 'CITY' && (
        <Field label="City">
          <input
            className="input"
            value={value.city}
            onChange={(e) => onChange({ ...value, city: e.target.value })}
          />
        </Field>
      )}
      {value.type === 'SPORT' && (
        <Field label="Sport">
          <select
            className="select"
            value={value.sportId}
            onChange={(e) => onChange({ ...value, sportId: e.target.value })}
          >
            {sports.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {value.type === 'VENUE_CUSTOMERS' && (
        <Field label="Venue">
          <select
            className="select"
            value={value.venueId}
            onChange={(e) => onChange({ ...value, venueId: e.target.value })}
          >
            {venues.data?.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {(value.type === 'NEW_USERS' || value.type === 'INACTIVE') && (
        <Field
          label={
            value.type === 'NEW_USERS' ? 'Joined in the last (days)' : 'No activity for (days)'
          }
        >
          <input
            className="input num"
            type="number"
            min={value.type === 'INACTIVE' ? 7 : 1}
            max={365}
            value={value.days}
            onChange={(e) => onChange({ ...value, days: Number(e.target.value) })}
          />
        </Field>
      )}
      <div className="alert">
        {preview.data ? (
          <span>
            <strong className="num">{count(preview.data.recipients)}</strong> people match ·{' '}
            <strong className="num">{count(preview.data.reachable)}</strong> have push enabled on a
            signed-in device. People who opted out of marketing or are suspended are always
            excluded.
          </span>
        ) : preview.isFetching ? (
          'Counting recipients…'
        ) : (
          'Choose an audience to see how many people it reaches.'
        )}
      </div>
    </div>
  );
}
const valid = (a: Audience) =>
  a.type === 'CITY'
    ? a.city.trim().length >= 2
    : a.type === 'VENUE_CUSTOMERS'
      ? !!a.venueId
      : a.type === 'NEW_USERS' || a.type === 'INACTIVE'
        ? a.days >= 1
        : true;

export function CampaignEditor({
  onClose,
  campaign,
}: {
  onClose: () => void;
  campaign?: {
    id: string;
    name: string;
    title: string;
    body: string;
    link: string | null;
    imageUrl: string | null;
    audience: Audience;
  };
}) {
  const router = useRouter();
  const { run, busy } = useAction();
  const [f, setF] = useState({
    name: campaign?.name ?? '',
    title: campaign?.title ?? '',
    body: campaign?.body ?? '',
    link: campaign?.link ?? '/book',
    imageUrl: campaign?.imageUrl ?? '',
  });
  const [audience, setAudience] = useState<Audience>(campaign?.audience ?? { type: 'ALL' });
  const linkInvalid = !!f.link && !parseDeepLink(f.link);
  async function save() {
    const body = { ...f, link: f.link || null, imageUrl: f.imageUrl || null, audience };
    const result = await run(
      () =>
        campaign
          ? api<{ id: string }>(`campaigns/${campaign.id}`, { method: 'PATCH', body })
          : api<{ id: string }>('campaigns', { body }),
      'Draft saved',
    );
    if (result) {
      onClose();
      if (!campaign) router.push(`/campaigns/${result.id}`);
    }
  }
  return (
    <Dialog
      wide
      title={campaign ? 'Edit campaign' : 'New push campaign'}
      description="Saved as a draft. Send a test to your own phone, then submit it for approval."
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={
              !f.name.trim() || !f.title.trim() || !f.body.trim() || linkInvalid || !valid(audience)
            }
            onClick={save}
          >
            Save draft
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 260px', gap: 20 }}>
        <div className="stack" style={{ gap: 12 }}>
          <Field label="Internal name" hint="Only staff see this">
            <input
              className="input"
              maxLength={80}
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
            />
          </Field>
          <Field label={`Notification title (${f.title.length}/65)`}>
            <input
              className="input"
              maxLength={65}
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
            />
          </Field>
          <Field label={`Message (${f.body.length}/240)`}>
            <textarea
              className="textarea"
              maxLength={240}
              value={f.body}
              onChange={(e) => setF({ ...f, body: e.target.value })}
            />
          </Field>
          <div className="grid-2">
            <Field
              label="Opens in the app"
              error={linkInvalid ? 'Use an in-app destination' : null}
            >
              <input
                className="input"
                list="campaign-links"
                value={f.link}
                onChange={(e) => setF({ ...f, link: e.target.value.trim() })}
              />
              <datalist id="campaign-links">
                {DEEP_LINK_EXAMPLES.filter((d) => !d.includes('<')).map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </Field>
            <Field label="Image URL" hint="Optional, https://">
              <input
                className="input"
                value={f.imageUrl}
                onChange={(e) => setF({ ...f, imageUrl: e.target.value })}
              />
            </Field>
          </div>
          <AudienceBuilder value={audience} onChange={setAudience} />
        </div>
        <div>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Lock-screen preview
          </div>
          <div
            style={{
              background: 'linear-gradient(160deg,#1d2b4a,#0b0c13)',
              borderRadius: 18,
              padding: 14,
              minHeight: 200,
            }}
          >
            <div
              style={{
                background: 'rgba(255,255,255,0.92)',
                color: '#0b0c13',
                borderRadius: 14,
                padding: 10,
              }}
            >
              <div className="row" style={{ gap: 6, fontSize: 11, color: '#555' }}>
                <span className="brand-mark" style={{ width: 16, height: 16, fontSize: 9 }}>
                  K
                </span>
                KHELDIM · now
              </div>
              <div style={{ fontWeight: 700, fontSize: 13, marginTop: 4 }}>
                {f.title || 'Notification title'}
              </div>
              <div style={{ fontSize: 12, marginTop: 2 }}>{f.body || 'Message text'}</div>
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
