'use client';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api, query } from '@/lib/client';
import { count, day, money, when } from '@/lib/format';
import { useAction, usePortal } from '@/components/providers';
import { DataTable } from '@/components/table';
import { Button, Dialog, Field, LoadingRows, PageHeader, StatusBadge, Tabs } from '@/components/ui';

type Offer = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  type: 'PERCENTAGE' | 'FIXED';
  value: number;
  maxDiscount: number | null;
  minAmount: number;
  startsAt: string;
  endsAt: string;
  totalLimit: number | null;
  perUserLimit: number;
  firstBookingOnly: boolean;
  venueIds: string[];
  sportIds: string[];
  fundedBy: 'PLATFORM' | 'VENUE';
  status: string;
  state: string;
  redemptions: number;
  discountTotal: number;
};
const STATES = ['', 'ACTIVE', 'SCHEDULED', 'DRAFT', 'EXPIRED', 'DISABLED'] as const;
const valueText = (o: Pick<Offer, 'type' | 'value' | 'maxDiscount'>) =>
  o.type === 'PERCENTAGE'
    ? `${o.value / 100}% off${o.maxDiscount ? ` (max ${money(o.maxDiscount)})` : ''}`
    : `${money(o.value)} off`;

function Offers() {
  const { can, confirm } = usePortal();
  const { run, busy } = useAction();
  const params = useSearchParams();
  const [state, setState] = useState<(typeof STATES)[number]>('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Offer | 'new' | null>(params.get('new') ? 'new' : null);
  const [viewing, setViewing] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['offers', state, q],
    queryFn: () => api<Offer[]>(`offers${query({ state, q })}`),
    placeholderData: (p) => p,
  });
  async function setStatus(o: Offer, activate: boolean) {
    const answer = await confirm({
      title: `${activate ? 'Activate' : 'Disable'} ${o.code}?`,
      description: activate
        ? `Customers can apply it from ${when(o.startsAt)} until ${when(o.endsAt)}. ${o.fundedBy === 'PLATFORM' ? 'Kheldim pays the discount from its commission.' : 'The venue absorbs the discount; Kheldim’s commission is unchanged.'}`
        : 'Customers can no longer apply it. Bookings that already used it keep their price.',
      confirmLabel: activate ? 'Activate offer' : 'Disable offer',
      danger: !activate,
      reason: 'required',
    });
    if (answer)
      await run(
        () =>
          api(`offers/${o.id}/${activate ? 'activate' : 'disable'}`, {
            body: { reason: answer.reason },
          }),
        activate ? 'Offer activated' : 'Offer disabled',
      );
  }
  return (
    <>
      <PageHeader
        title="Offers & coupons"
        description="Coupon codes are validated and priced by the server when a booking is made. Discounts apply to the court price only."
        actions={
          can('offers.manage') && (
            <Button variant="primary" icon="plus" onClick={() => setEditing('new')}>
              New offer
            </Button>
          )
        }
      />
      <div style={{ marginBottom: 12 }}>
        <Tabs
          value={state}
          onChange={setState}
          items={STATES.map((s) => ({
            value: s,
            label: s ? s.charAt(0) + s.slice(1).toLowerCase() : 'All',
          }))}
        />
      </div>
      <DataTable
        rows={list.data}
        loading={list.isLoading}
        refetching={list.isFetching && !list.isLoading}
        error={list.error}
        retry={() => list.refetch()}
        rowKey={(r) => r.id}
        toolbar={
          <input
            className="input"
            type="search"
            placeholder="Code or name"
            aria-label="Search offers"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        }
        empty={{
          title: 'No offers yet',
          body: 'Create a launch offer such as 10% off the first booking.',
        }}
        columns={[
          {
            key: 'code',
            header: 'Code',
            sort: (r) => r.code,
            render: (r) => (
              <div>
                <span className="code">{r.code}</span>
                <div className="small muted">{r.name}</div>
              </div>
            ),
          },
          { key: 'value', header: 'Discount', render: (r) => valueText(r) },
          {
            key: 'funded',
            header: 'Funded by',
            render: (r) => (r.fundedBy === 'PLATFORM' ? 'Kheldim' : 'Venue'),
          },
          {
            key: 'state',
            header: 'State',
            sort: (r) => r.state,
            render: (r) => <StatusBadge status={r.state} />,
          },
          {
            key: 'window',
            header: 'Valid',
            render: (r) => (
              <span className="small">
                {day(r.startsAt)} – {day(r.endsAt)}
              </span>
            ),
          },
          {
            key: 'used',
            header: 'Redeemed',
            align: 'right',
            sort: (r) => r.redemptions,
            render: (r) => (
              <span className="num">
                {count(r.redemptions)}
                {r.totalLimit ? ` / ${count(r.totalLimit)}` : ''}
              </span>
            ),
          },
          {
            key: 'cost',
            header: 'Discount given',
            align: 'right',
            optional: true,
            sort: (r) => r.discountTotal,
            render: (r) => <span className="num">{money(r.discountTotal)}</span>,
          },
          {
            key: 'actions',
            header: '',
            align: 'right',
            render: (r) => (
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <Button size="sm" onClick={() => setViewing(r.id)}>
                  Results
                </Button>
                {can('offers.manage') && r.status !== 'DISABLED' && (
                  <Button size="sm" onClick={() => setEditing(r)}>
                    Edit
                  </Button>
                )}
                {can('offers.manage') && r.status !== 'ACTIVE' && r.state !== 'EXPIRED' && (
                  <Button
                    size="sm"
                    variant="primary"
                    busy={busy}
                    onClick={() => setStatus(r, true)}
                  >
                    Activate
                  </Button>
                )}
                {can('offers.manage') && r.status === 'ACTIVE' && (
                  <Button size="sm" busy={busy} onClick={() => setStatus(r, false)}>
                    Disable
                  </Button>
                )}
              </div>
            ),
          },
        ]}
      />
      {editing && (
        <OfferEditor offer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
      {viewing && <Performance id={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

const toLocal = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
function OfferEditor({ offer, onClose }: { offer: Offer | null; onClose: () => void }) {
  const { run, busy } = useAction();
  const venues = useQuery({
    queryKey: ['catalog', 'venues'],
    queryFn: () => api<{ id: string; name: string; city: string }[]>('catalog/venues'),
  });
  const sports = useQuery({
    queryKey: ['catalog', 'sports'],
    queryFn: () => api<{ id: string; name: string }[]>('catalog/sports'),
  });
  const used = (offer?.redemptions ?? 0) > 0;
  const [f, setF] = useState({
    code: offer?.code ?? '',
    name: offer?.name ?? '',
    description: offer?.description ?? '',
    type: offer?.type ?? ('PERCENTAGE' as 'PERCENTAGE' | 'FIXED'),
    value: offer
      ? String(offer.type === 'PERCENTAGE' ? offer.value / 100 : offer.value / 100)
      : '10',
    maxDiscount: offer?.maxDiscount ? String(offer.maxDiscount / 100) : '',
    minAmount: offer ? String(offer.minAmount / 100) : '0',
    startsAt: toLocal(offer?.startsAt ?? new Date().toISOString()),
    endsAt: toLocal(offer?.endsAt ?? new Date(Date.now() + 14 * 86400000).toISOString()),
    totalLimit: offer?.totalLimit ? String(offer.totalLimit) : '',
    perUserLimit: String(offer?.perUserLimit ?? 1),
    firstBookingOnly: offer?.firstBookingOnly ?? false,
    venueIds: offer?.venueIds ?? [],
    sportIds: offer?.sportIds ?? [],
    fundedBy: offer?.fundedBy ?? ('PLATFORM' as 'PLATFORM' | 'VENUE'),
    reason: '',
  });
  const set = <K extends keyof typeof f>(key: K, value: (typeof f)[K]) =>
    setF((x) => ({ ...x, [key]: value }));
  async function save() {
    const body = {
      ...(used
        ? {}
        : {
            code: f.code,
            type: f.type,
            value:
              f.type === 'PERCENTAGE'
                ? Math.round(Number(f.value) * 100)
                : Math.round(Number(f.value) * 100),
            maxDiscount: f.maxDiscount ? Math.round(Number(f.maxDiscount) * 100) : null,
            minAmount: Math.round(Number(f.minAmount || 0) * 100),
            fundedBy: f.fundedBy,
            firstBookingOnly: f.firstBookingOnly,
          }),
      name: f.name,
      ...(f.description ? { description: f.description } : {}),
      startsAt: new Date(f.startsAt).toISOString(),
      endsAt: new Date(f.endsAt).toISOString(),
      totalLimit: f.totalLimit ? Number(f.totalLimit) : null,
      perUserLimit: Number(f.perUserLimit),
      venueIds: f.venueIds,
      sportIds: f.sportIds,
    };
    const result = await run(
      () =>
        offer
          ? api(`offers/${offer.id}`, { method: 'PATCH', body: { ...body, reason: f.reason } })
          : api('offers', { body }),
      offer ? 'Offer updated' : 'Offer saved as a draft. Activate it when ready.',
    );
    if (result) onClose();
  }
  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  return (
    <Dialog
      wide
      title={offer ? `Edit ${offer.code}` : 'New offer'}
      description={
        used
          ? 'Customers have used this offer, so its code, value, funding and eligibility rules are locked. Disable it and create a new one to change them.'
          : 'New offers are saved as drafts.'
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
            disabled={!!offer && f.reason.trim().length < 3}
            onClick={save}
          >
            {offer ? 'Save changes' : 'Save draft'}
          </Button>
        </>
      }
    >
      <div className="grid-2">
        <Field label="Coupon code" hint="Customers type this. Letters, numbers and dashes.">
          <input
            className="input"
            disabled={used}
            value={f.code}
            onChange={(e) => set('code', e.target.value.toUpperCase())}
          />
        </Field>
        <Field label="Internal name">
          <input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
      </div>
      <div className="grid-3">
        <Field label="Discount type">
          <select
            className="select"
            disabled={used}
            value={f.type}
            onChange={(e) => set('type', e.target.value as 'PERCENTAGE' | 'FIXED')}
          >
            <option value="PERCENTAGE">Percentage of court price</option>
            <option value="FIXED">Fixed amount (NPR)</option>
          </select>
        </Field>
        <Field label={f.type === 'PERCENTAGE' ? 'Percent off' : 'Amount off (NPR)'}>
          <input
            className="input num"
            type="number"
            min={0}
            disabled={used}
            value={f.value}
            onChange={(e) => set('value', e.target.value)}
          />
        </Field>
        <Field label="Maximum discount (NPR)" hint="Optional cap">
          <input
            className="input num"
            type="number"
            min={0}
            disabled={used || f.type === 'FIXED'}
            value={f.maxDiscount}
            onChange={(e) => set('maxDiscount', e.target.value)}
          />
        </Field>
      </div>
      <div className="grid-3">
        <Field label="Minimum court amount (NPR)">
          <input
            className="input num"
            type="number"
            min={0}
            disabled={used}
            value={f.minAmount}
            onChange={(e) => set('minAmount', e.target.value)}
          />
        </Field>
        <Field label="Total redemptions" hint="Blank = unlimited">
          <input
            className="input num"
            type="number"
            min={1}
            value={f.totalLimit}
            onChange={(e) => set('totalLimit', e.target.value)}
          />
        </Field>
        <Field label="Uses per customer">
          <input
            className="input num"
            type="number"
            min={1}
            max={100}
            value={f.perUserLimit}
            onChange={(e) => set('perUserLimit', e.target.value)}
          />
        </Field>
      </div>
      <div className="grid-2">
        <Field label="Starts (your local time)">
          <input
            className="input"
            type="datetime-local"
            value={f.startsAt}
            onChange={(e) => set('startsAt', e.target.value)}
          />
        </Field>
        <Field label="Ends (your local time)">
          <input
            className="input"
            type="datetime-local"
            value={f.endsAt}
            onChange={(e) => set('endsAt', e.target.value)}
          />
        </Field>
      </div>
      <fieldset
        className="card card-pad"
        style={{ border: '1px solid var(--border)' }}
        disabled={used}
      >
        <legend className="small" style={{ fontWeight: 600, padding: '0 4px' }}>
          Who pays for the discount?
        </legend>
        <label className="check">
          <input
            type="radio"
            name="funded"
            checked={f.fundedBy === 'PLATFORM'}
            onChange={() => set('fundedBy', 'PLATFORM')}
          />
          <span>
            <strong>Kheldim</strong> — the discount comes out of Kheldim’s commission; the venue
            receives its normal share.
          </span>
        </label>
        <label className="check" style={{ marginTop: 8 }}>
          <input
            type="radio"
            name="funded"
            checked={f.fundedBy === 'VENUE'}
            onChange={() => set('fundedBy', 'VENUE')}
          />
          <span>
            <strong>The venue</strong> — the venue’s share is reduced; Kheldim’s commission is
            unchanged. Agree this with the venue first.
          </span>
        </label>
      </fieldset>
      <label className="check">
        <input
          type="checkbox"
          disabled={used}
          checked={f.firstBookingOnly}
          onChange={(e) => set('firstBookingOnly', e.target.checked)}
        />{' '}
        Only for a customer’s first paid booking
      </label>
      <Field
        label={`Venues (${f.venueIds.length ? f.venueIds.length : 'all'})`}
        hint="Leave all unticked for every venue"
      >
        <div
          style={{
            maxHeight: 140,
            overflowY: 'auto',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: 8,
          }}
        >
          {venues.data ? (
            venues.data.map((v) => (
              <label key={v.id} className="check" style={{ padding: 3 }}>
                <input
                  type="checkbox"
                  checked={f.venueIds.includes(v.id)}
                  onChange={() => set('venueIds', toggle(f.venueIds, v.id))}
                />
                {v.name} <span className="muted small">· {v.city}</span>
              </label>
            ))
          ) : (
            <LoadingRows rows={2} />
          )}
        </div>
      </Field>
      <Field label={`Sports (${f.sportIds.length ? f.sportIds.length : 'all'})`}>
        <div className="row">
          {sports.data?.map((s) => (
            <label key={s.id} className="check">
              <input
                type="checkbox"
                checked={f.sportIds.includes(s.id)}
                onChange={() => set('sportIds', toggle(f.sportIds, s.id))}
              />
              {s.name}
            </label>
          ))}
        </div>
      </Field>
      <Field label="Description" hint="Optional, internal">
        <input
          className="input"
          value={f.description}
          onChange={(e) => set('description', e.target.value)}
        />
      </Field>
      {offer && (
        <Field label="Reason for the change (kept in the audit log)">
          <textarea
            className="textarea"
            value={f.reason}
            onChange={(e) => set('reason', e.target.value)}
          />
        </Field>
      )}
    </Dialog>
  );
}

function Performance({ id, onClose }: { id: string; onClose: () => void }) {
  const data = useQuery({
    queryKey: ['offer', id],
    queryFn: () =>
      api<{
        offer: Offer;
        attempts: number;
        redemptions: number;
        paidRedemptions: number;
        uniqueCustomers: number;
        discountTotal: number;
        bookingValue: number;
      }>(`offers/${id}`),
  });
  const d = data.data;
  return (
    <Dialog
      title={d ? `${d.offer.code} results` : 'Offer results'}
      onClose={onClose}
      footer={
        <Button data-close onClick={onClose}>
          Close
        </Button>
      }
    >
      {!d ? (
        <LoadingRows rows={4} />
      ) : (
        <dl className="kv num">
          <dt>Codes applied at checkout</dt>
          <dd>{count(d.attempts)}</dd>
          <dt>Still valid (not expired/cancelled)</dt>
          <dd>{count(d.redemptions)}</dd>
          <dt>Paid bookings with this offer</dt>
          <dd>{count(d.paidRedemptions)}</dd>
          <dt>Unique paying customers</dt>
          <dd>{count(d.uniqueCustomers)}</dd>
          <dt>Booking value with the offer</dt>
          <dd>{money(d.bookingValue)}</dd>
          <dt>Discount given</dt>
          <dd>
            {money(d.discountTotal)}{' '}
            <span className="muted small">
              ({d.offer.fundedBy === 'PLATFORM' ? 'Kheldim' : 'venues'})
            </span>
          </dd>
          <dt>Current state</dt>
          <dd>
            <StatusBadge status={d.offer.state} />
          </dd>
        </dl>
      )}
    </Dialog>
  );
}
export default function OffersPage() {
  return (
    <Suspense>
      <Offers />
    </Suspense>
  );
}
