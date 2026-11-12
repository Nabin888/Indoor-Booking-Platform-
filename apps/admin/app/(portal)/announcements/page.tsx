'use client';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { DEEP_LINK_EXAMPLES, parseDeepLink } from '@kheldim/domain';
import { api } from '@/lib/client';
import { titleCase, when } from '@/lib/format';
import { useAction, usePortal } from '@/components/providers';
import { DataTable } from '@/components/table';
import { Button, Dialog, Field, LoadingRows, PageHeader, StatusBadge } from '@/components/ui';

type Announcement = {
  id: string;
  title: string;
  body: string;
  kind: string;
  placement: 'HOME_BANNER' | 'CARD' | 'POPUP';
  audience: 'ALL' | 'PLAYERS' | 'VENUE_OWNERS';
  priority: number;
  imageUrl: string | null;
  ctaLabel: string | null;
  ctaLink: string | null;
  status: string;
  state: string;
  publishAt: string | null;
  expiresAt: string | null;
  frequency: 'ALWAYS' | 'ONCE_PER_USER' | 'ONCE_PER_SESSION';
  dismissible: boolean;
  version: number;
  updatedAt: string;
};
const KINDS = ['PROMOTION', 'FEATURE', 'EVENT', 'POLICY', 'MAINTENANCE', 'CRITICAL'];
const PLACEMENT = {
  HOME_BANNER: 'Home banner',
  CARD: 'Announcement card',
  POPUP: 'Pop-up',
} as const;

function Announcements() {
  const { confirm } = usePortal();
  const { run, busy } = useAction();
  const params = useSearchParams();
  const [editing, setEditing] = useState<Announcement | 'new' | null>(
    params.get('new') ? 'new' : null,
  );
  const [history, setHistory] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['announcements'],
    queryFn: () => api<Announcement[]>('announcements'),
  });
  async function publish(a: Announcement) {
    const answer = await confirm({
      title: `Publish “${a.title}”?`,
      description:
        a.publishAt && new Date(a.publishAt) > new Date()
          ? `It goes live at ${when(a.publishAt)}.`
          : 'It appears in the app within about a minute.',
      confirmLabel: 'Publish',
    });
    if (answer)
      await run(() => api(`announcements/${a.id}/publish`, { body: {} }), 'Announcement published');
  }
  async function archive(a: Announcement) {
    const answer = await confirm({
      title: `Archive “${a.title}”?`,
      description: 'It is removed from the app. Archived items stay in history.',
      confirmLabel: 'Archive',
      danger: true,
      reason: 'required',
    });
    if (answer)
      await run(
        () => api(`announcements/${a.id}/archive`, { body: { reason: answer.reason } }),
        'Announcement archived',
      );
  }
  return (
    <>
      <PageHeader
        title="Announcements"
        description="Banners, cards and pop-ups shown in the app without a release. Published content is cached by the app for up to a minute."
        actions={
          <Button variant="primary" icon="plus" onClick={() => setEditing('new')}>
            New announcement
          </Button>
        }
      />
      <DataTable
        rows={list.data}
        loading={list.isLoading}
        error={list.error}
        retry={() => list.refetch()}
        rowKey={(r) => r.id}
        empty={{
          title: 'No announcements yet',
          body: 'Use a home banner to promote your launch offer.',
        }}
        columns={[
          {
            key: 'title',
            header: 'Title',
            sort: (r) => r.title,
            render: (r) => (
              <div>
                <strong>{r.title}</strong>
                <div
                  className="small muted"
                  style={{
                    maxWidth: 360,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {r.body}
                </div>
              </div>
            ),
          },
          {
            key: 'placement',
            header: 'Placement',
            sort: (r) => r.placement,
            render: (r) => PLACEMENT[r.placement],
          },
          {
            key: 'kind',
            header: 'Type',
            render: (r) => (
              <span
                className={
                  r.kind === 'CRITICAL'
                    ? 'badge danger'
                    : r.kind === 'MAINTENANCE'
                      ? 'badge warn'
                      : 'badge'
                }
              >
                {titleCase(r.kind)}
              </span>
            ),
          },
          {
            key: 'audience',
            header: 'Audience',
            optional: true,
            render: (r) => titleCase(r.audience),
          },
          {
            key: 'state',
            header: 'State',
            sort: (r) => r.state,
            render: (r) => <StatusBadge status={r.state} />,
          },
          {
            key: 'window',
            header: 'Live window',
            render: (r) => (
              <span className="small">
                {r.publishAt ? when(r.publishAt) : 'On publish'} →{' '}
                {r.expiresAt ? when(r.expiresAt) : 'no expiry'}
              </span>
            ),
          },
          {
            key: 'actions',
            header: '',
            align: 'right',
            render: (r) => (
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <Button size="sm" onClick={() => setHistory(r.id)}>
                  History
                </Button>
                {r.status !== 'ARCHIVED' && (
                  <Button size="sm" onClick={() => setEditing(r)}>
                    Edit
                  </Button>
                )}
                {r.status === 'DRAFT' && (
                  <Button size="sm" variant="primary" busy={busy} onClick={() => publish(r)}>
                    Publish
                  </Button>
                )}
                {r.status === 'PUBLISHED' && (
                  <Button size="sm" busy={busy} onClick={() => archive(r)}>
                    Archive
                  </Button>
                )}
              </div>
            ),
          },
        ]}
      />
      {editing && (
        <Editor item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
      {history && <History id={history} onClose={() => setHistory(null)} />}
    </>
  );
}

const toLocal = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
function Editor({ item, onClose }: { item: Announcement | null; onClose: () => void }) {
  const { run, busy } = useAction();
  const [f, setF] = useState({
    title: item?.title ?? '',
    body: item?.body ?? '',
    kind: item?.kind ?? 'PROMOTION',
    placement: item?.placement ?? 'HOME_BANNER',
    audience: item?.audience ?? 'ALL',
    priority: String(item?.priority ?? 0),
    imageUrl: item?.imageUrl ?? '',
    ctaLabel: item?.ctaLabel ?? '',
    ctaLink: item?.ctaLink ?? '',
    publishAt: toLocal(item?.publishAt ?? null),
    expiresAt: toLocal(item?.expiresAt ?? null),
    frequency: item?.frequency ?? 'ALWAYS',
    dismissible: item?.dismissible ?? true,
  });
  const set = <K extends keyof typeof f>(key: K, value: (typeof f)[K]) =>
    setF((x) => ({ ...x, [key]: value }));
  const critical = f.kind === 'CRITICAL' || f.kind === 'MAINTENANCE';
  const linkInvalid = !!f.ctaLink && !parseDeepLink(f.ctaLink);
  async function save() {
    const body = {
      title: f.title,
      body: f.body,
      kind: f.kind,
      placement: f.placement,
      audience: f.audience,
      priority: Number(f.priority),
      imageUrl: f.imageUrl || null,
      ctaLabel: f.ctaLabel || null,
      ctaLink: f.ctaLink || null,
      publishAt: f.publishAt ? new Date(f.publishAt).toISOString() : null,
      expiresAt: f.expiresAt ? new Date(f.expiresAt).toISOString() : null,
      frequency: f.placement === 'POPUP' ? f.frequency : 'ALWAYS',
      dismissible: critical ? f.dismissible : true,
    };
    const result = await run(
      () =>
        item
          ? api(`announcements/${item.id}`, { method: 'PATCH', body })
          : api('announcements', { body }),
      item ? 'Saved' : 'Draft saved',
    );
    if (result) onClose();
  }
  return (
    <Dialog
      wide
      title={item ? 'Edit announcement' : 'New announcement'}
      description={
        item?.status === 'PUBLISHED'
          ? 'This is live: saving updates it in the app immediately.'
          : 'Saved as a draft until you publish it.'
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
            disabled={
              !f.title.trim() || !f.body.trim() || linkInvalid || !!f.ctaLabel !== !!f.ctaLink
            }
            onClick={save}
          >
            Save
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 260px', gap: 20 }}>
        <div className="stack" style={{ gap: 12 }}>
          <Field label="Title">
            <input
              className="input"
              maxLength={80}
              value={f.title}
              onChange={(e) => set('title', e.target.value)}
            />
          </Field>
          <Field label="Message">
            <textarea
              className="textarea"
              maxLength={600}
              value={f.body}
              onChange={(e) => set('body', e.target.value)}
            />
          </Field>
          <div className="grid-3">
            <Field label="Placement">
              <select
                className="select"
                value={f.placement}
                onChange={(e) => set('placement', e.target.value as Announcement['placement'])}
              >
                {Object.entries(PLACEMENT).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Type">
              <select
                className="select"
                value={f.kind}
                onChange={(e) => set('kind', e.target.value)}
              >
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {titleCase(k)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Audience">
              <select
                className="select"
                value={f.audience}
                onChange={(e) => set('audience', e.target.value as Announcement['audience'])}
              >
                <option value="ALL">Everyone</option>
                <option value="PLAYERS">Players</option>
                <option value="VENUE_OWNERS">Venue owners</option>
              </select>
            </Field>
          </div>
          <div className="grid-2">
            <Field label="Button label" hint="Optional">
              <input
                className="input"
                maxLength={30}
                value={f.ctaLabel}
                onChange={(e) => set('ctaLabel', e.target.value)}
              />
            </Field>
            <Field
              label="Button opens"
              error={linkInvalid ? 'Use an in-app destination from the list' : null}
            >
              <input
                className="input"
                list="deep-links"
                placeholder="/book"
                value={f.ctaLink}
                onChange={(e) => set('ctaLink', e.target.value.trim())}
              />
              <datalist id="deep-links">
                {DEEP_LINK_EXAMPLES.filter((d) => !d.includes('<')).map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </Field>
          </div>
          <Field label="Image URL" hint="Optional, https:// only">
            <input
              className="input"
              value={f.imageUrl}
              onChange={(e) => set('imageUrl', e.target.value)}
            />
          </Field>
          <div className="grid-3">
            <Field label="Show from" hint="Blank = when published">
              <input
                className="input"
                type="datetime-local"
                value={f.publishAt}
                onChange={(e) => set('publishAt', e.target.value)}
              />
            </Field>
            <Field label="Hide after" hint="Blank = no expiry">
              <input
                className="input"
                type="datetime-local"
                value={f.expiresAt}
                onChange={(e) => set('expiresAt', e.target.value)}
              />
            </Field>
            <Field label="Priority" hint="Higher shows first">
              <input
                className="input num"
                type="number"
                min={0}
                max={100}
                value={f.priority}
                onChange={(e) => set('priority', e.target.value)}
              />
            </Field>
          </div>
          {f.placement === 'POPUP' && (
            <Field label="How often to show the pop-up">
              <select
                className="select"
                value={f.frequency}
                onChange={(e) => set('frequency', e.target.value as Announcement['frequency'])}
              >
                <option value="ONCE_PER_USER">Once per person</option>
                <option value="ONCE_PER_SESSION">Once per app session</option>
                <option value="ALWAYS">Every time the app opens</option>
              </select>
            </Field>
          )}
          {critical ? (
            <label className="check">
              <input
                type="checkbox"
                checked={!f.dismissible}
                onChange={(e) => set('dismissible', !e.target.checked)}
              />{' '}
              Players cannot dismiss this notice (critical notices only)
            </label>
          ) : (
            <p className="small muted">Marketing content can always be dismissed by players.</p>
          )}
        </div>
        <div>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Preview
          </div>
          <div
            style={{
              background: '#f7f7f8',
              borderRadius: 18,
              padding: 12,
              border: '1px solid var(--border)',
            }}
          >
            <div
              style={{
                background:
                  f.kind === 'CRITICAL'
                    ? '#fef3f2'
                    : f.kind === 'MAINTENANCE'
                      ? '#fffaeb'
                      : '#0b0c13',
                color: f.kind === 'CRITICAL' || f.kind === 'MAINTENANCE' ? '#0b0c13' : '#fff',
                borderRadius: 14,
                padding: 14,
                minHeight: 120,
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  opacity: 0.7,
                  textTransform: 'uppercase',
                  letterSpacing: 0.6,
                }}
              >
                {PLACEMENT[f.placement]}
              </div>
              <div style={{ fontWeight: 700, fontSize: 16, marginTop: 4 }}>
                {f.title || 'Title'}
              </div>
              <div style={{ fontSize: 13, marginTop: 4, opacity: 0.85 }}>
                {f.body || 'Your message appears here.'}
              </div>
              {f.ctaLabel && (
                <div
                  style={{
                    display: 'inline-block',
                    marginTop: 10,
                    background: '#c1f21a',
                    color: '#0b0c13',
                    borderRadius: 999,
                    padding: '6px 14px',
                    fontWeight: 700,
                    fontSize: 13,
                  }}
                >
                  {f.ctaLabel} →
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

function History({ id, onClose }: { id: string; onClose: () => void }) {
  const rows = useQuery({
    queryKey: ['announcement-history', id],
    queryFn: () =>
      api<
        {
          id: string;
          action: string;
          actorName: string;
          reason: string | null;
          createdAt: string;
          after: { version?: number } | null;
        }[]
      >(`announcements/${id}/history`),
  });
  return (
    <Dialog
      title="Change history"
      onClose={onClose}
      footer={
        <Button data-close onClick={onClose}>
          Close
        </Button>
      }
    >
      {!rows.data ? (
        <LoadingRows rows={3} />
      ) : (
        <ol className="stack" style={{ gap: 10, margin: 0, paddingLeft: 18 }}>
          {rows.data.map((r) => (
            <li key={r.id}>
              <strong>{titleCase(r.action.replace('announcement.', ''))}</strong>
              {r.after?.version ? ` · version ${r.after.version}` : ''}
              <div className="small muted">
                {r.actorName} · {when(r.createdAt)}
              </div>
              {r.reason && <div className="small">“{r.reason}”</div>}
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}
export default function AnnouncementsPage() {
  return (
    <Suspense>
      <Announcements />
    </Suspense>
  );
}
