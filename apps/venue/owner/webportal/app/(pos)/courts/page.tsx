'use client';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '@/lib/client';
import { money, nepalToday, periodsLabel as periods, slotLabel, when } from '@/lib/format';
import type { CalendarCourt } from '@/lib/types';
import { PricingPanel } from '@/components/pricing';
import { useAction, usePos } from '@/components/providers';
import { Thumb } from '@/components/shell';
import { Button, Dialog, Empty, Failed, Field, Head, Loading } from '@/components/ui';

type Court = {
  id: string;
  name: string;
  format: string;
  sport: { id: string; name: string };
  basePrice: number;
  active: boolean;
  blocks: { startsAt: string; reason: string | null }[];
};
type Courts = {
  venue: { image: string; openingHour: number | null; closingHour: number | null };
  courts: Court[];
};
type Sport = { id: string; name: string };

export default function CourtsPage() {
  const { venue, can } = usePos();
  const [editing, setEditing] = useState<Court | null>(null);
  const [blocking, setBlocking] = useState<Court | null>(null);
  const [adding, setAdding] = useState(false);
  const data = useQuery({
    queryKey: ['courts', venue.id],
    queryFn: () => api<Courts>(`venues/${encodeURIComponent(venue.id)}/courts`),
  });
  const manage = can('MANAGER');
  const groups = Object.entries(
    (data.data?.courts ?? []).reduce<Record<string, Court[]>>((all, c) => {
      (all[c.sport.name] ??= []).push(c);
      return all;
    }, {}),
  ).sort(([a], [b]) => a.localeCompare(b));
  return (
    <>
      <Head
        title="Courts & pricing"
        subtitle="Courts by sport, hourly prices and blocked time. Price changes apply to hours not yet booked."
        actions={
          manage && (
            <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>
              Add court
            </Button>
          )
        }
      />
      {data.error ? (
        <div className="card">
          <Failed error={data.error} retry={() => data.refetch()} />
        </div>
      ) : !data.data ? (
        <div className="card">
          <Loading />
        </div>
      ) : !data.data.courts.length ? (
        <div className="card">
          <Empty title="No courts yet">
            {manage ? 'Add your first court with "Add court".' : 'Ask the owner to add courts.'}
          </Empty>
        </div>
      ) : (
        <div className="stack" style={{ gap: 26 }}>
          <PricingPanel
            courts={data.data.courts}
            open={data.data.venue.openingHour ?? 6}
            close={data.data.venue.closingHour ?? 21}
          />
          {groups.map(([sport, courts]) => (
            <section key={sport} aria-labelledby={`sport-${sport}`}>
              <h2 id={`sport-${sport}`} className="sport-heading">
                {sport}
                <span className="pill">
                  {courts.length} court{courts.length === 1 ? '' : 's'}
                </span>
              </h2>
              <div className="grid-3">
                {courts.map((c) => (
                  <CourtCard
                    key={c.id}
                    court={c}
                    image={data.data!.venue.image}
                    manage={manage}
                    onEdit={() => setEditing(c)}
                    onBlock={() => setBlocking(c)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {adding && <AddCourt onClose={() => setAdding(false)} />}
      {editing && <EditCourt court={editing} onClose={() => setEditing(null)} />}
      {blocking && <TimeBlocks court={blocking} onClose={() => setBlocking(null)} />}
    </>
  );
}

function CourtCard({
  court: c,
  image,
  manage,
  onEdit,
  onBlock,
}: {
  court: Court;
  image: string;
  manage: boolean;
  onEdit: () => void;
  onBlock: () => void;
}) {
  return (
    <section className="card" style={{ overflow: 'hidden', opacity: c.active ? 1 : 0.65 }}>
      <div style={{ height: 120, display: 'grid' }}>
        <Thumb image={image} className="court-cover" />
      </div>
      <div className="card-pad stack" style={{ gap: 10 }}>
        <div className="spread">
          <span>
            <strong style={{ fontSize: 18 }}>{c.name}</strong>
            <span className="muted" style={{ display: 'block' }}>
              {c.sport.name} · {c.format}
            </span>
          </span>
          <span className={`pill ${c.active ? 'ok' : ''}`}>{c.active ? 'Active' : 'Inactive'}</span>
        </div>
        <div className="spread">
          <span className="muted">Base price</span>
          <strong className="num" style={{ fontSize: 20 }}>
            {money(c.basePrice)}
            <span className="small muted"> /hour</span>
          </strong>
        </div>
        <div>
          <span className="muted small">Upcoming blocked hours</span>
          {c.blocks.length ? (
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }} className="small">
              {c.blocks.slice(0, 4).map((b) => (
                <li key={b.startsAt}>
                  {when(b.startsAt)} · {b.reason ?? 'Blocked'}
                </li>
              ))}
              {c.blocks.length > 4 && <li>and {c.blocks.length - 4} more hours</li>}
            </ul>
          ) : (
            <p className="small" style={{ marginTop: 4 }}>
              None
            </p>
          )}
        </div>
        {manage && (
          <div className="row">
            <Button size="sm" onClick={onEdit}>
              Edit price & details
            </Button>
            <Button size="sm" icon="wrench" onClick={onBlock}>
              Block or reopen time
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

const NEW = '__new__';
const FORMAT_HINT: Record<string, string> = {
  futsal: '5-a-side',
  cricket: 'Box cricket · 6-a-side',
  basketball: 'Full court',
  badminton: 'Single court',
  'table-tennis': 'Single table',
  snooker: 'Full-size table',
};

function AddCourt({ onClose }: { onClose: () => void }) {
  const { venue } = usePos();
  const { run, busy } = useAction();
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => api<Sport[]>('sports') });
  const [sportId, setSportId] = useState('');
  const [sportName, setSportName] = useState('');
  const [name, setName] = useState('');
  const [format, setFormat] = useState('');
  const [price, setPrice] = useState('');
  const chosen = sportId || sports.data?.[0]?.id || NEW;
  const creating = chosen === NEW;
  const ready =
    name.trim().length >= 1 &&
    format.trim().length >= 1 &&
    Number(price) >= 100 &&
    (!creating || sportName.trim().length >= 2);
  return (
    <Dialog
      wide
      title="Add a court"
      description="File it under a sport so players and your staff can find it. Bookable hours open right away, following your venue hours."
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!ready}
            onClick={async () => {
              const r = await run(
                () =>
                  api<{ hours: number; sport: Sport }>(
                    `venues/${encodeURIComponent(venue.id)}/courts`,
                    {
                      body: {
                        name: name.trim(),
                        format: format.trim(),
                        basePrice: Math.round(Number(price) * 100),
                        ...(creating ? { sportName: sportName.trim() } : { sportId: chosen }),
                      },
                    },
                  ),
                (r) =>
                  `${name.trim()} added under ${r.sport.name}${r.hours ? ` · ${r.hours} bookable hours opened` : ''}`,
              );
              if (r) onClose();
            }}
          >
            Add court
          </Button>
        </>
      }
    >
      <div className="field">
        <span>Sport category</span>
        <div className="sport-picks" role="radiogroup" aria-label="Sport category">
          {(sports.data ?? []).map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={chosen === s.id}
              className={`sport-pick ${chosen === s.id ? 'on' : ''}`}
              onClick={() => setSportId(s.id)}
            >
              {s.name}
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={creating}
            className={`sport-pick ${creating ? 'on' : ''}`}
            onClick={() => setSportId(NEW)}
          >
            + New category
          </button>
        </div>
      </div>
      {creating && (
        <Field
          label="New category name"
          hint="For example Swimming, Cricsal or Pickleball. It joins Kheldim's sports list."
        >
          <input
            className="input"
            maxLength={30}
            value={sportName}
            onChange={(e) => setSportName(e.target.value)}
          />
        </Field>
      )}
      <div className="grid-3">
        <Field label="Court name">
          <input
            className="input"
            maxLength={40}
            placeholder="Court 2"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Format">
          <input
            className="input"
            maxLength={60}
            placeholder={FORMAT_HINT[chosen] ?? 'e.g. 25 m pool, full court'}
            value={format}
            onChange={(e) => setFormat(e.target.value)}
          />
        </Field>
        <Field label="Price per hour (NPR)">
          <input
            className="input num"
            type="number"
            min={100}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </Field>
      </div>
    </Dialog>
  );
}

function EditCourt({ court, onClose }: { court: Court; onClose: () => void }) {
  const { run, busy } = useAction();
  const [name, setName] = useState(court.name);
  const [format, setFormat] = useState(court.format);
  const [price, setPrice] = useState(String(court.basePrice / 100));
  const [active, setActive] = useState(court.active);
  const [apply, setApply] = useState(true);
  return (
    <Dialog
      title={`Edit ${court.name}`}
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            onClick={async () => {
              const r = await run(
                () =>
                  api<{ repriced: number }>(`courts/${encodeURIComponent(court.id)}`, {
                    method: 'PATCH',
                    body: {
                      name,
                      format,
                      basePrice: Math.round(Number(price) * 100),
                      active,
                      applyToFutureSlots: apply,
                    },
                  }),
                (r) => (r.repriced ? `Saved · ${r.repriced} future hours repriced` : 'Saved'),
              );
              if (r) onClose();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid-2">
        <Field label="Court name">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Format">
          <input className="input" value={format} onChange={(e) => setFormat(e.target.value)} />
        </Field>
      </div>
      <Field label="Price per hour (NPR)">
        <input
          className="input num"
          type="number"
          min={100}
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
      </Field>
      <label className="row">
        <input type="checkbox" checked={apply} onChange={(e) => setApply(e.target.checked)} /> Apply
        the new price to future hours that are not booked yet
      </label>
      <label className="row">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />{' '}
        Court is open for bookings
      </label>
    </Dialog>
  );
}

/**
 * Pick any hours of a day (click, or drag across them), block the free ones or reopen the
 * blocked ones, optionally for the next days too. Booked hours can't be picked.
 */
function TimeBlocks({ court, onClose }: { court: Court; onClose: () => void }) {
  const { venue } = usePos();
  const { run, busy } = useAction();
  const [date, setDate] = useState(nepalToday());
  const [days, setDays] = useState(1);
  const [reason, setReason] = useState('Maintenance');
  const [picked, setPicked] = useState<number[]>([]);
  const painting = useRef<null | boolean>(null);
  const cal = useQuery({
    queryKey: ['calendar', venue.id, date],
    queryFn: () =>
      api<CalendarCourt[]>(`venues/${encodeURIComponent(venue.id)}/calendar?date=${date}`),
  });
  const slots = cal.data?.find((c) => c.id === court.id)?.slots ?? [];
  const pickable = (s: (typeof slots)[number]) => s.state === 'AVAILABLE' || s.state === 'BLOCKED';
  const toBlock = slots.filter((s) => picked.includes(s.hour) && s.state === 'AVAILABLE');
  const toOpen = slots.filter((s) => picked.includes(s.hour) && s.state === 'BLOCKED');
  const paint = (hour: number, on: boolean) =>
    setPicked((list) => (on ? [...new Set([...list, hour])] : list.filter((h) => h !== hour)));
  const preset = (from: number, to: number) =>
    setPicked(
      slots
        .filter((s) => s.hour >= from && s.hour < to && s.state === 'AVAILABLE')
        .map((s) => s.hour),
    );
  async function submit(unblock: boolean) {
    const hours = (unblock ? toOpen : toBlock).map((s) => s.hour);
    const r = await run(
      () =>
        api<{ changed: number; skippedBooked: number }>(
          `courts/${encodeURIComponent(court.id)}/blocks`,
          {
            method: unblock ? 'DELETE' : 'POST',
            body: { date, hours, days, ...(unblock ? {} : { reason }) },
          },
        ),
      (r) =>
        `${r.changed} hour${r.changed === 1 ? '' : 's'} ${unblock ? 'reopened' : 'blocked'} · ${periods(hours)}${days > 1 ? ` for ${days} days` : ''}${r.skippedBooked ? ` · ${r.skippedBooked} already booked, left as is` : ''}`,
    );
    if (r) setPicked([]);
  }
  return (
    <Dialog
      wide
      title={`Block or reopen time · ${court.name}`}
      description="Click hours (or drag across them). Free hours you pick can be blocked; blocked hours can be reopened. Booked hours stay booked."
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Done
          </Button>
          <Button busy={busy} disabled={!toOpen.length} onClick={() => submit(true)}>
            Reopen {toOpen.length || ''} hour{toOpen.length === 1 ? '' : 's'}
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!toBlock.length || reason.trim().length < 2}
            onClick={() => submit(false)}
          >
            Block {toBlock.length || ''} hour{toBlock.length === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <div className="grid-3">
        <Field label="Day">
          <input
            className="input"
            type="date"
            value={date}
            min={nepalToday()}
            onChange={(e) => {
              if (e.target.value) {
                setDate(e.target.value);
                setPicked([]);
              }
            }}
          />
        </Field>
        <Field label="Repeat">
          <select className="select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>Only this day</option>
            <option value={7}>This day and the next 6 (a week)</option>
            <option value={14}>Two weeks</option>
            <option value={30}>30 days</option>
          </select>
        </Field>
        <Field label="Reason (shown on the calendar)">
          <input
            className="input"
            maxLength={80}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </div>
      <div className="row small" style={{ gap: 8 }}>
        <span className="muted">Quick pick:</span>
        <Button size="sm" variant="ghost" onClick={() => preset(6, 9)}>
          Morning 6–9 AM
        </Button>
        <Button size="sm" variant="ghost" onClick={() => preset(13, 15)}>
          Afternoon 1–3 PM
        </Button>
        <Button size="sm" variant="ghost" onClick={() => preset(17, 21)}>
          Evening 5–9 PM
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setPicked([])}>
          Clear
        </Button>
      </div>
      {cal.isLoading ? (
        <Loading rows={3} />
      ) : !slots.length ? (
        <Empty title="No bookable hours on this day">
          Set opening hours under Settings, or choose another day.
        </Empty>
      ) : (
        <div
          className="hour-grid"
          onPointerUp={() => (painting.current = null)}
          onPointerLeave={() => (painting.current = null)}
        >
          {slots.map((s) => {
            const on = picked.includes(s.hour);
            const can = pickable(s);
            return (
              <button
                key={s.id}
                type="button"
                disabled={!can}
                aria-pressed={on}
                className={`hour ${s.state.toLowerCase()} ${on ? 'picked' : ''}`}
                onPointerDown={(e) => {
                  if (!can) return;
                  e.currentTarget.releasePointerCapture(e.pointerId);
                  painting.current = !on;
                  paint(s.hour, !on);
                }}
                onPointerEnter={() => {
                  if (can && painting.current !== null) paint(s.hour, painting.current);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    paint(s.hour, !on);
                  }
                }}
              >
                <strong>{slotLabel(s.hour)}</strong>
                <span>
                  {s.state === 'BOOKED'
                    ? 'Booked'
                    : s.state === 'PAST'
                      ? 'Past'
                      : s.state === 'BLOCKED'
                        ? (s.blockReason ?? 'Blocked')
                        : 'Open'}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <p className="small muted" role="status">
        {picked.length
          ? `Picked ${periods(picked)}${days > 1 ? `, repeated for ${days} days` : ''}.`
          : 'Nothing picked yet.'}
      </p>
    </Dialog>
  );
}
