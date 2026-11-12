'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { priceFor, ruleDays, WEEKDAYS, type PriceRule } from '@kheldim/domain';
import { api } from '@/lib/client';
import { dayPill, money, nepalToday, shiftDay, slotLabel, spanLabel } from '@/lib/format';
import { useAction, usePos } from '@/components/providers';
import { Button, Dialog, Empty, Field, Loading, Segment } from '@/components/ui';

type Court = { id: string; name: string; basePrice: number; sport: { name: string } };
type When = 'WEEKDAYS' | 'WEEKEND' | 'EVERY' | 'PICK' | 'DATE';
const DAYS_FOR: Record<Exclude<When, 'PICK' | 'DATE'>, number[]> = {
  WEEKDAYS: [1, 2, 3, 4, 5],
  WEEKEND: [0, 6],
  EVERY: [0, 1, 2, 3, 4, 5, 6],
};
const rupees = (paisa: number) => (paisa / 100).toLocaleString('en-IN');

/**
 * Dynamic pricing: owners set hourly prices for weekdays, weekends, holidays or quiet hours.
 * New rules reprice every unbooked future hour at once, and players see the new price live.
 */
export function PricingPanel({
  courts,
  open,
  close,
}: {
  courts: Court[];
  open: number;
  close: number;
}) {
  const { venue, can, confirm } = usePos();
  const { run } = useAction();
  const [adding, setAdding] = useState(false);
  const [mapCourt, setMapCourt] = useState('');
  const rules = useQuery({
    queryKey: ['price-rules', venue.id],
    queryFn: () => api<PriceRule[]>(`venues/${encodeURIComponent(venue.id)}/price-rules`),
  });
  const manage = can('MANAGER');
  const court = courts.find((c) => c.id === mapCourt) ?? courts[0];
  const courtName = (id: string | null) =>
    id ? (courts.find((c) => c.id === id)?.name ?? 'One court') : 'All courts';
  const hours = Array.from({ length: Math.max(0, close - open) }, (_, i) => open + i);
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(nepalToday(), i));
  return (
    <section className="card pricing" aria-labelledby="pricing-title">
      <div className="spread card-pad" style={{ paddingBottom: 8 }}>
        <span>
          <h2 id="pricing-title" className="card-title">
            Dynamic pricing
          </h2>
          <span className="small muted">
            Charge more when demand is high (weekends, festivals, evenings) and less in quiet hours.
            Booked hours keep the price they were sold at.
          </span>
        </span>
        {manage && (
          <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>
            Add price rule
          </Button>
        )}
      </div>
      <div className="card-pad stack" style={{ paddingTop: 8 }}>
        {rules.isLoading ? (
          <Loading rows={2} />
        ) : !rules.data?.length ? (
          <Empty title="No price rules yet">
            Every hour uses the court&apos;s base price. Add a rule such as &ldquo;Weekend · NPR
            2,200&rdquo; or &ldquo;Weekday afternoons · NPR 1,200&rdquo;.
          </Empty>
        ) : (
          <div className="rules">
            {rules.data.map((r) => (
              <div key={r.id} className="rule">
                <span className={`rule-kind ${r.date ? 'holiday' : ''}`}>
                  {r.date ? 'Holiday' : ruleDays(r)}
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <strong>{r.label}</strong>
                  <span className="small muted" style={{ display: 'block' }}>
                    {r.date ? dayPill(r.date) : ruleDays(r)} · {spanLabel(r.fromHour, r.toHour)} ·{' '}
                    {courtName(r.courtId)}
                  </span>
                </span>
                <strong className="num rule-price">{money(r.price)}</strong>
                {manage && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove ${r.label}`}
                    onClick={async () => {
                      const ok = await confirm({
                        title: `Remove "${r.label}"?`,
                        description: 'Unbooked hours go back to the base price or other rules.',
                        confirmLabel: 'Remove rule',
                        danger: true,
                      });
                      if (ok)
                        await run(
                          () =>
                            api<{ repriced: number }>(
                              `venues/${encodeURIComponent(venue.id)}/price-rules/${r.id}`,
                              { method: 'DELETE' },
                            ),
                          (x) => `Rule removed · ${x.repriced} hours repriced`,
                        );
                    }}
                  >
                    Remove
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
        {court && hours.length > 0 && (
          <div className="stack" style={{ gap: 10 }}>
            <div className="spread">
              <strong>Price map · next 7 days</strong>
              {courts.length > 1 && (
                <Segment
                  label="Court"
                  value={court.id}
                  onChange={setMapCourt}
                  items={courts.map((c) => ({ value: c.id, label: c.name }))}
                />
              )}
            </div>
            <div className="price-map-scroll">
              <table className="price-map">
                <thead>
                  <tr>
                    <th scope="col">Day</th>
                    {hours.map((h) => (
                      <th key={h} scope="col">
                        {slotLabel(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {days.map((d) => (
                    <tr key={d}>
                      <th scope="row">{dayPill(d)}</th>
                      {hours.map((h) => {
                        const price = priceFor(court.basePrice, rules.data ?? [], court.id, d, h);
                        const tier =
                          price > court.basePrice ? 'peak' : price < court.basePrice ? 'saver' : '';
                        return (
                          <td
                            key={h}
                            className={tier}
                            title={`${dayPill(d)} ${spanLabel(h, h + 1)}: ${money(price)}`}
                          >
                            {rupees(price)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="small muted">
              Base price {money(court.basePrice)}/hour · <span className="tier-dot peak" /> above
              base · <span className="tier-dot saver" /> below base. The player app shows the same
              prices.
            </p>
          </div>
        )}
      </div>
      {adding && (
        <AddRule courts={courts} open={open} close={close} onClose={() => setAdding(false)} />
      )}
    </section>
  );
}

function AddRule({
  courts,
  open,
  close,
  onClose,
}: {
  courts: Court[];
  open: number;
  close: number;
  onClose: () => void;
}) {
  const { venue } = usePos();
  const { run, busy } = useAction();
  const [label, setLabel] = useState('');
  const [courtId, setCourtId] = useState('');
  const [when, setWhen] = useState<When>('WEEKEND');
  const [picked, setPicked] = useState<number[]>([1, 2, 3, 4, 5]);
  const [date, setDate] = useState(nepalToday());
  const [from, setFrom] = useState(open);
  const [to, setTo] = useState(close);
  const [price, setPrice] = useState('');
  const days = when === 'DATE' ? [] : when === 'PICK' ? picked : DAYS_FOR[when];
  const presets: [string, number, number][] = [
    ['All day', open, close],
    ['Morning', open, Math.min(close, 10)],
    ['Midday', 11, 15],
    ['Evening', 17, close],
  ];
  const valid =
    label.trim().length >= 2 &&
    Number(price) >= 100 &&
    to > from &&
    (when === 'DATE' ? !!date : days.length > 0);
  const hours = Array.from({ length: 25 }, (_, h) => h);
  return (
    <Dialog
      wide
      title="Add a price rule"
      description="The price applies to matching hours that are not booked yet, from now on."
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!valid}
            onClick={async () => {
              const r = await run(
                () =>
                  api<{ repriced: number }>(`venues/${encodeURIComponent(venue.id)}/price-rules`, {
                    body: {
                      label: label.trim(),
                      courtId: courtId || null,
                      days,
                      date: when === 'DATE' ? date : null,
                      fromHour: from,
                      toHour: to,
                      price: Math.round(Number(price) * 100),
                    },
                  }),
                (x) => `${label.trim()} saved · ${x.repriced} hours repriced`,
              );
              if (r) onClose();
            }}
          >
            Save rule
          </Button>
        </>
      }
    >
      <div className="grid-2">
        <Field label="Name">
          <input
            className="input"
            maxLength={40}
            placeholder="Weekend peak, Dashain, Afternoon saver…"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </Field>
        <Field label="Courts">
          <select className="select" value={courtId} onChange={(e) => setCourtId(e.target.value)}>
            <option value="">All courts</option>
            {courts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.sport.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="field">
        <span>When</span>
        <Segment
          label="When"
          value={when}
          onChange={setWhen}
          items={[
            { value: 'WEEKDAYS', label: 'Mon–Fri' },
            { value: 'WEEKEND', label: 'Sat & Sun' },
            { value: 'EVERY', label: 'Every day' },
            { value: 'PICK', label: 'Pick days' },
            { value: 'DATE', label: 'Holiday date' },
          ]}
        />
      </div>
      {when === 'PICK' && (
        <div className="sport-picks" role="group" aria-label="Days">
          {WEEKDAYS.map((d, i) => (
            <button
              key={d}
              type="button"
              aria-pressed={picked.includes(i)}
              className={`sport-pick ${picked.includes(i) ? 'on' : ''}`}
              onClick={() =>
                setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))
              }
            >
              {d}
            </button>
          ))}
        </div>
      )}
      {when === 'DATE' && (
        <Field label="Date" hint="Festivals and public holidays, e.g. Dashain or Tihar.">
          <input
            className="input"
            type="date"
            min={nepalToday()}
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
          />
        </Field>
      )}
      <div className="field">
        <span>Hours</span>
        <div className="sport-picks" role="group" aria-label="Hours">
          {presets.map(([name, a, b]) => (
            <button
              key={name}
              type="button"
              className={`sport-pick ${from === a && to === b ? 'on' : ''}`}
              onClick={() => {
                setFrom(a);
                setTo(b);
              }}
            >
              {name} · {spanLabel(a, b)}
            </button>
          ))}
        </div>
      </div>
      <div className="grid-3">
        <Field label="From">
          <select className="select" value={from} onChange={(e) => setFrom(Number(e.target.value))}>
            {hours.slice(0, 24).map((h) => (
              <option key={h} value={h}>
                {h % 12 || 12}:00 {h < 12 ? 'AM' : 'PM'}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Until">
          <select className="select" value={to} onChange={(e) => setTo(Number(e.target.value))}>
            {hours.slice(1).map((h) => (
              <option key={h} value={h}>
                {h === 24 ? 'Midnight' : `${h % 12 || 12}:00 ${h < 12 ? 'AM' : 'PM'}`}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Price per hour (NPR)">
          <input
            className="input num"
            type="number"
            min={100}
            placeholder="2200"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </Field>
      </div>
      {valid && (
        <p className="alert" role="status">
          {when === 'DATE' ? dayPill(date) : ruleDays({ days, date: null })} · {spanLabel(from, to)}{' '}
          → <strong>NPR {Number(price).toLocaleString('en-IN')}</strong>/hour on{' '}
          {courtId ? courts.find((c) => c.id === courtId)?.name : 'all courts'}
        </p>
      )}
    </Dialog>
  );
}
