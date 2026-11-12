'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/client';
import { money, when } from '@/lib/format';
import { useAction, usePos } from '@/components/providers';
import {
  Button,
  Card,
  Dialog,
  Empty,
  Failed,
  Field,
  Head,
  Loading,
  Segment,
} from '@/components/ui';

type Offer = {
  id: string;
  code: string;
  name: string;
  type: 'PERCENTAGE' | 'FIXED';
  value: number;
  maxDiscount: number | null;
  minAmount: number;
  startsAt: string;
  endsAt: string;
  totalLimit: number | null;
  perUserLimit: number;
  state: string;
  redemptions: number;
  discountGiven: number;
};

export default function OffersPage() {
  const { venue, can, confirm } = usePos();
  const { run } = useAction();
  const [creating, setCreating] = useState(false);
  const offers = useQuery({
    queryKey: ['offers', venue.id],
    queryFn: () => api<Offer[]>(`venues/${encodeURIComponent(venue.id)}/offers`),
  });
  const manage = can('MANAGER');
  return (
    <>
      <Head
        title="Offers"
        subtitle="Coupon codes for your venue. Your venue funds the discount; Kheldim’s commission is unchanged. Players enter the code when booking."
        actions={
          manage && (
            <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
              New offer
            </Button>
          )
        }
      />
      <Card pad={false}>
        {offers.error ? (
          <Failed error={offers.error} retry={() => offers.refetch()} />
        ) : !offers.data ? (
          <Loading />
        ) : !offers.data.length ? (
          <Empty title="No offers yet">Create a code such as WEEKDAY10 to fill quiet hours.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Discount</th>
                  <th>Valid</th>
                  <th>Status</th>
                  <th className="right">Used</th>
                  <th className="right">Discount given</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {offers.data.map((o) => (
                  <tr key={o.id} style={{ cursor: 'default' }}>
                    <td>
                      <strong className="num">{o.code}</strong>
                      <div className="small muted">{o.name}</div>
                    </td>
                    <td>
                      {o.type === 'PERCENTAGE' ? `${o.value / 100}% off` : `${money(o.value)} off`}
                      {o.maxDiscount ? (
                        <div className="small muted">max {money(o.maxDiscount)}</div>
                      ) : null}
                    </td>
                    <td className="small">
                      {when(o.startsAt)} – {when(o.endsAt)}
                    </td>
                    <td>
                      <span
                        className={`pill ${o.state === 'ACTIVE' ? 'ok' : o.state === 'SCHEDULED' ? 'info' : ''}`}
                      >
                        {o.state.charAt(0) + o.state.slice(1).toLowerCase()}
                      </span>
                    </td>
                    <td className="right num">
                      {o.redemptions}
                      {o.totalLimit ? ` / ${o.totalLimit}` : ''}
                    </td>
                    <td className="right num">{money(o.discountGiven)}</td>
                    <td className="right">
                      {manage && o.state !== 'DISABLED' && o.state !== 'EXPIRED' && (
                        <Button
                          size="sm"
                          onClick={async () => {
                            if (
                              await confirm({
                                title: `Stop offer ${o.code}?`,
                                description:
                                  'Players can no longer use it. Bookings that already used it keep their price.',
                                confirmLabel: 'Stop offer',
                                danger: true,
                              })
                            )
                              await run(
                                () =>
                                  api(
                                    `venues/${encodeURIComponent(venue.id)}/offers/${o.id}/disable`,
                                    { method: 'POST' },
                                  ),
                                'Offer stopped',
                              );
                          }}
                        >
                          Stop
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && <NewOffer venueId={venue.id} onClose={() => setCreating(false)} />}
    </>
  );
}

const local = (d: Date) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
function NewOffer({ venueId, onClose }: { venueId: string; onClose: () => void }) {
  const { run, busy } = useAction();
  const [f, setF] = useState({
    code: '',
    name: '',
    type: 'PERCENTAGE' as 'PERCENTAGE' | 'FIXED',
    value: '10',
    maxDiscount: '',
    minAmount: '0',
    startsAt: local(new Date()),
    endsAt: local(new Date(Date.now() + 30 * 86400000)),
    totalLimit: '',
    perUserLimit: '1',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Dialog
      wide
      title="New offer"
      description="Active right away for the dates you choose. Only valid at this venue."
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={f.code.trim().length < 3 || f.name.trim().length < 3}
            onClick={async () => {
              const ok = await run(
                () =>
                  api(`venues/${encodeURIComponent(venueId)}/offers`, {
                    body: {
                      code: f.code.trim().toUpperCase(),
                      name: f.name.trim(),
                      type: f.type,
                      value:
                        f.type === 'PERCENTAGE'
                          ? Math.round(Number(f.value) * 100)
                          : Math.round(Number(f.value) * 100),
                      maxDiscount:
                        f.type === 'PERCENTAGE' && f.maxDiscount
                          ? Math.round(Number(f.maxDiscount) * 100)
                          : null,
                      minAmount: Math.round(Number(f.minAmount || 0) * 100),
                      startsAt: new Date(f.startsAt).toISOString(),
                      endsAt: new Date(f.endsAt).toISOString(),
                      totalLimit: f.totalLimit ? Number(f.totalLimit) : null,
                      perUserLimit: Number(f.perUserLimit || 1),
                    },
                  }),
                'Offer created',
              );
              if (ok) onClose();
            }}
          >
            Create offer
          </Button>
        </>
      }
    >
      <div className="grid-2">
        <Field label="Coupon code">
          <input
            className="input"
            value={f.code}
            onChange={(e) => setF((x) => ({ ...x, code: e.target.value.toUpperCase() }))}
          />
        </Field>
        <Field label="Name (for you)">
          <input className="input" value={f.name} onChange={set('name')} />
        </Field>
      </div>
      <Segment
        label="Discount type"
        value={f.type}
        onChange={(type) => setF((x) => ({ ...x, type }))}
        items={[
          { value: 'PERCENTAGE', label: 'Percent off' },
          { value: 'FIXED', label: 'Fixed amount off' },
        ]}
      />
      <div className="grid-3">
        <Field label={f.type === 'PERCENTAGE' ? 'Percent' : 'Amount (NPR)'}>
          <input
            className="input num"
            type="number"
            min={1}
            value={f.value}
            onChange={set('value')}
          />
        </Field>
        <Field label="Max discount (NPR)" hint="Optional">
          <input
            className="input num"
            type="number"
            min={0}
            disabled={f.type === 'FIXED'}
            value={f.maxDiscount}
            onChange={set('maxDiscount')}
          />
        </Field>
        <Field label="Minimum court amount (NPR)">
          <input
            className="input num"
            type="number"
            min={0}
            value={f.minAmount}
            onChange={set('minAmount')}
          />
        </Field>
      </div>
      <div className="grid-2">
        <Field label="Starts">
          <input
            className="input"
            type="datetime-local"
            value={f.startsAt}
            onChange={set('startsAt')}
          />
        </Field>
        <Field label="Ends">
          <input
            className="input"
            type="datetime-local"
            value={f.endsAt}
            onChange={set('endsAt')}
          />
        </Field>
      </div>
      <div className="grid-2">
        <Field label="Total uses" hint="Blank = unlimited">
          <input
            className="input num"
            type="number"
            min={1}
            value={f.totalLimit}
            onChange={set('totalLimit')}
          />
        </Field>
        <Field label="Uses per player">
          <input
            className="input num"
            type="number"
            min={1}
            max={100}
            value={f.perUserLimit}
            onChange={set('perUserLimit')}
          />
        </Field>
      </div>
    </Dialog>
  );
}
