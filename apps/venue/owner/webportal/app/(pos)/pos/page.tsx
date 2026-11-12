'use client';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api } from '@/lib/client';
import { CHANNEL, clock, dayPill, money, nepalToday, shiftDay, slotLabel } from '@/lib/format';
import type { BookingDetail, CalendarCourt } from '@/lib/types';
import { BookedCelebration } from '@/components/celebrate';
import { MethodPicker, type METHODS } from '@/components/collect';
import { useAction, usePos } from '@/components/providers';
import { Button, Empty, Field, Loading, Segment } from '@/components/ui';

type Slot = CalendarCourt['slots'][number];
type Status = 'free' | 'booked' | 'hold' | 'play' | 'in' | 'done' | 'blocked' | 'past';
const LABEL: Record<Status, string> = {
  free: 'Available',
  booked: 'Booked',
  hold: 'On hold',
  play: 'In play',
  in: 'Checked in',
  done: 'Completed',
  blocked: 'Blocked',
  past: 'Past',
};
const ACCENTS = ['#16a34a', '#2563eb', '#f59e0b', '#db2777', '#0891b2', '#7c3aed'];
const rupees = (paisa: number) => (paisa / 100).toLocaleString('en-IN');
const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

function statusOf(s: Slot): Status {
  if (s.state === 'AVAILABLE') return 'free';
  if (s.state === 'BLOCKED') return 'blocked';
  const b = s.booking;
  if (!b) return 'past';
  if (b.state === 'AWAITING_PAYMENT') return 'hold';
  if (b.state === 'IN_PLAY') return 'play';
  if (b.state === 'CHECKED_IN') return 'in';
  if (b.state === 'COMPLETED') return 'done';
  return 'booked';
}

/** Ticks every 30 s so "now" stays current on the board. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function Pos() {
  const params = useSearchParams();
  const router = useRouter();
  const { venue, toast, live } = usePos();
  const { run, busy } = useAction();
  const now = useNow();
  const today = nepalToday();
  const [date, setDate] = useState(params.get('date') ?? today);
  const [pick, setPick] = useState<{ courtId: string; slots: string[] } | null>(
    params.get('court') && params.get('slot')
      ? { courtId: params.get('court')!, slots: [params.get('slot')!] }
      : null,
  );
  const [channel, setChannel] = useState<'WALK_IN' | 'PHONE'>('WALK_IN');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [coupon, setCoupon] = useState('');
  const [showCoupon, setShowCoupon] = useState(false);
  const [pay, setPay] = useState<'FULL' | 'PART' | 'LATER'>('FULL');
  const [part, setPart] = useState('');
  const [method, setMethod] = useState<(typeof METHODS)[number]>('CASH');
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [done, setDone] = useState<BookingDetail | null>(null);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const cal = useQuery({
    queryKey: ['calendar', venue.id, date],
    queryFn: () =>
      api<CalendarCourt[]>(`venues/${encodeURIComponent(venue.id)}/calendar?date=${date}`),
    refetchInterval: 60000,
    placeholderData: (p) => p,
  });
  const courts = useMemo(() => cal.data ?? [], [cal.data]);
  const sections = useMemo(() => {
    const bySport = new Map<string, CalendarCourt[]>();
    for (const c of courts) bySport.set(c.sport, [...(bySport.get(c.sport) ?? []), c]);
    return [...bySport.entries()].map(([sport, list], i) => ({
      sport,
      courts: list,
      accent: ACCENTS[i % ACCENTS.length]!,
      hours: [...new Set(list.flatMap((c) => c.slots.map((s) => s.hour)))].sort((a, b) => a - b),
    }));
  }, [courts]);
  // One sport at a time, so every court's whole day fits on screen without side-scrolling.
  const [sportTab, setSportTab] = useState('');
  const active =
    sections.find((s) => s.sport === sportTab) ??
    sections.find((s) => s.courts.some((c) => c.id === pick?.courtId)) ??
    sections[0];
  const count = (st: Status[]) =>
    courts.reduce((n, c) => n + c.slots.filter((s) => st.includes(statusOf(s))).length, 0);

  // Real time: flash hours that someone else just took, and drop them from the ticket.
  const seen = useRef<{ date: string; states: Map<string, Status> } | null>(null);
  const mine = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!cal.data || cal.isPlaceholderData) return;
    const states = new Map<string, Status>();
    const changed: { court: CalendarCourt; slot: Slot; status: Status }[] = [];
    for (const court of cal.data)
      for (const slot of court.slots) {
        const status = statusOf(slot);
        states.set(slot.id, status);
        const before = seen.current?.date === date ? seen.current.states.get(slot.id) : undefined;
        if (before === 'free' && status !== 'free' && !mine.current.has(slot.id))
          changed.push({ court, slot, status });
      }
    seen.current = { date, states };
    if (!changed.length) return;
    const ids = changed.map((c) => c.slot.id);
    setFlash((f) => new Set([...f, ...ids]));
    setTimeout(() => setFlash((f) => new Set([...f].filter((id) => !ids.includes(id)))), 5000);
    for (const { court, slot, status } of changed.slice(0, 3)) {
      const who = slot.booking ? CHANNEL[slot.booking.channel as keyof typeof CHANNEL] : null;
      toast(
        `${court.name} · ${slotLabel(slot.hour)} ${status === 'hold' ? 'is being booked' : 'was just booked'}${who ? ` (${who})` : ''}`,
      );
    }
    setPick((p) => {
      if (!p || !p.slots.some((id) => ids.includes(id))) return p;
      toast('An hour on your ticket was just taken. It has been removed.', 'error');
      const left = p.slots.filter((id) => !ids.includes(id));
      return left.length ? { ...p, slots: left } : null;
    });
  }, [cal.data, cal.isPlaceholderData, date, toast]);

  const court = courts.find((c) => c.id === pick?.courtId);
  const chosen = court?.slots.filter((s) => pick!.slots.includes(s.id)) ?? [];
  const total = chosen.reduce((s, x) => s + x.price, 0);
  const paidNow =
    pay === 'FULL'
      ? total
      : pay === 'LATER'
        ? 0
        : Math.min(total, Math.round(Number(part || 0) * 100));
  const digits = phone.replace(/\D/g, '');
  const ready =
    chosen.length > 0 &&
    name.trim().length >= 2 &&
    digits.length >= 10 &&
    (pay !== 'PART' || (paidNow > 0 && paidNow < total));
  const lookup = useQuery({
    queryKey: ['customer-lookup', venue.id, digits],
    queryFn: () =>
      api<{ id: string; name: string; phone: string; bookings: number }[]>(
        `venues/${encodeURIComponent(venue.id)}/customers?q=${digits}`,
      ),
    enabled: digits.length >= 6,
    staleTime: 60000,
  });
  const regulars = (lookup.data ?? []).slice(0, 3);

  function toggle(c: CalendarCourt, s: Slot) {
    setPick((p) => {
      if (!p || p.courtId !== c.id) {
        if (p?.slots.length) toast(`One court per booking: switched to ${c.name}.`);
        return { courtId: c.id, slots: [s.id] };
      }
      const slots = p.slots.includes(s.id) ? p.slots.filter((x) => x !== s.id) : [...p.slots, s.id];
      return slots.length ? { ...p, slots } : null;
    });
  }
  async function confirmBooking() {
    chosen.forEach((s) => mine.current.add(s.id));
    const booking = await run(
      () =>
        api<BookingDetail>(`venues/${encodeURIComponent(venue.id)}/counter-bookings`, {
          key,
          body: {
            slotIds: chosen.map((s) => s.id),
            customerName: name.trim(),
            customerPhone: digits,
            channel,
            equipment: [],
            ...(coupon.trim() ? { couponCode: coupon.trim().toUpperCase() } : {}),
            paidNow,
            method,
          },
        }),
      'Booking confirmed',
    );
    if (booking) setDone(booking);
  }
  function reset() {
    setDone(null);
    setPick(null);
    setName('');
    setPhone('');
    setCoupon('');
    setPay('FULL');
    setPart('');
    setKey(crypto.randomUUID());
  }
  const nowHour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kathmandu',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now),
  );

  if (done)
    return (
      <div className="pos-page">
        <BookedCelebration booking={done} onNew={reset} />
      </div>
    );
  return (
    <div className="pos-page">
      <section className="pos-hero">
        <div className="pos-hero-copy">
          <span className="pos-kicker">
            <span className={`live-dot ${live ? 'on' : ''}`} aria-hidden /> Walk-in POS ·{' '}
            {live ? 'live' : 'reconnecting'}
          </span>
          <h1>Book a court</h1>
          <p>
            Tap open hours on any court. Bookings from the Kheldim app appear here the moment they
            happen.
          </p>
        </div>
        <div className="pos-stats" aria-label="Hours on this day">
          {(
            [
              ['free', 'Open', count(['free'])],
              ['booked', 'Booked', count(['booked', 'play', 'in', 'done'])],
              ['hold', 'On hold', count(['hold'])],
              ['blocked', 'Blocked', count(['blocked'])],
            ] as const
          ).map(([tone, label, n]) => (
            <div key={tone} className={`pos-stat ${tone}`}>
              <strong className="num">{cal.data ? n : '–'}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
        <div className="day-strip" role="group" aria-label="Day">
          {Array.from({ length: 7 }, (_, i) => shiftDay(today, i)).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={d === date}
              className={`day-pill ${d === date ? 'on' : ''}`}
              onClick={() => {
                setDate(d);
                setPick(null);
              }}
            >
              <span>{d === today ? 'Today' : dayPill(d).split(' ')[0]}</span>
              <strong className="num">{Number(d.slice(8))}</strong>
            </button>
          ))}
          <input
            className="input day-input"
            type="date"
            aria-label="Pick another day"
            value={date}
            min={today}
            onChange={(e) => {
              if (e.target.value) {
                setDate(e.target.value);
                setPick(null);
              }
            }}
          />
        </div>
      </section>

      <div className="pos-layout">
        <div className="pos-board">
          <div className="legend" aria-label="Legend">
            {(['free', 'booked', 'hold', 'play', 'blocked', 'past'] as const).map((st) => (
              <span key={st} className="legend-item">
                <i className={`cell-swatch ${st}`} aria-hidden />
                {LABEL[st]}
              </span>
            ))}
            <span className="legend-item">
              <i className="tier-dot peak" aria-hidden /> Peak price
            </span>
            <span className="legend-item">
              <i className="tier-dot saver" aria-hidden /> Saver price
            </span>
          </div>
          {cal.error ? (
            <div className="card card-pad">
              <Empty title="Could not load the courts">Check the connection and try again.</Empty>
            </div>
          ) : !cal.data ? (
            <div className="card card-pad">
              <Loading rows={6} />
            </div>
          ) : !sections.length ? (
            <div className="card card-pad">
              <Empty title="No courts open on this day">
                Add courts under Courts & Pricing or set opening hours in Settings.
              </Empty>
            </div>
          ) : (
            <>
              <div className="sport-tabs" role="tablist" aria-label="Sport">
                {sections.map((sec) => {
                  const on = sec.sport === active?.sport;
                  const open = sec.courts.reduce(
                    (n, c) => n + c.slots.filter((s) => s.state === 'AVAILABLE').length,
                    0,
                  );
                  const news = sec.courts.some((c) => c.slots.some((s) => flash.has(s.id)));
                  return (
                    <button
                      key={sec.sport}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      className={`sport-tab ${on ? 'on' : ''}`}
                      style={{ '--accent': sec.accent } as CSSProperties}
                      onClick={() => setSportTab(sec.sport)}
                    >
                      <span className="sport-badge" aria-hidden>
                        {sec.sport.slice(0, 1)}
                      </span>
                      <span>
                        <strong>{sec.sport}</strong>
                        <small>
                          {sec.courts.length} court{sec.courts.length === 1 ? '' : 's'} · {open}{' '}
                          open
                        </small>
                      </span>
                      {news && !on && <span className="tab-new">NEW</span>}
                    </button>
                  );
                })}
              </div>
              {active && (
                <section
                  className="sport-panel"
                  role="tabpanel"
                  aria-label={active.sport}
                  style={{ '--accent': active.accent } as CSSProperties}
                >
                  {active.courts.map((c) => {
                    const counts = (st: Status[]) =>
                      c.slots.filter((s) => st.includes(statusOf(s))).length;
                    return (
                      <div
                        key={c.id}
                        className={`pos-court ${pick?.courtId === c.id ? 'active' : ''}`}
                      >
                        <header className="pos-court-head">
                          <strong>{c.name}</strong>
                          <span className="muted small">
                            {c.format} · {money(c.basePrice)}/hour
                          </span>
                          <span className="court-counts">
                            <span className="pill ok">{counts(['free'])} available</span>
                            <span className="pill info">
                              {counts(['booked', 'play', 'in', 'done'])} booked
                            </span>
                            {counts(['hold']) > 0 && (
                              <span className="pill warn">{counts(['hold'])} on hold</span>
                            )}
                          </span>
                        </header>
                        <div className="hour-boxes">
                          {c.slots.map((s) => {
                            const status = statusOf(s);
                            const picked = pick?.courtId === c.id && pick.slots.includes(s.id);
                            const tier =
                              s.price > c.basePrice ? 'peak' : s.price < c.basePrice ? 'saver' : '';
                            const b = s.booking;
                            const who = b ? CHANNEL[b.channel as keyof typeof CHANNEL] : undefined;
                            const statusText =
                              status === 'free'
                                ? picked
                                  ? 'Selected'
                                  : tier === 'peak'
                                    ? 'Available · Peak'
                                    : tier === 'saver'
                                      ? 'Available · Saver'
                                      : 'Available'
                                : status === 'booked'
                                  ? `Booked · ${who}`
                                  : status === 'hold'
                                    ? 'On hold · paying'
                                    : status === 'blocked'
                                      ? 'Blocked'
                                      : LABEL[status];
                            const label = `${c.name}, ${slotLabel(s.hour)}: ${statusText}${
                              status === 'free'
                                ? `, ${money(s.price)}`
                                : b
                                  ? `, ${b.customerName}`
                                  : ''
                            }`;
                            return (
                              <button
                                key={s.id}
                                type="button"
                                title={label}
                                aria-label={label}
                                aria-pressed={status === 'free' ? picked : undefined}
                                disabled={status === 'blocked' || status === 'past'}
                                className={[
                                  'cell',
                                  'hbox',
                                  status,
                                  picked && 'picked',
                                  flash.has(s.id) && 'flash',
                                  tier,
                                  date === today && s.hour === nowHour && 'now',
                                ]
                                  .filter(Boolean)
                                  .join(' ')}
                                onClick={() =>
                                  status === 'free'
                                    ? toggle(c, s)
                                    : b && router.push(`/bookings/${b.id}`)
                                }
                              >
                                <span className="hbox-time num">{slotLabel(s.hour)}</span>
                                <span className="hbox-main">
                                  {status === 'free'
                                    ? `NPR ${rupees(s.price)}`
                                    : b
                                      ? b.customerName
                                      : status === 'blocked'
                                        ? (s.blockReason ?? 'Maintenance')
                                        : '—'}
                                </span>
                                <span className="hbox-status">{statusText}</span>
                                {flash.has(s.id) && <span className="cell-new">NEW</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}
            </>
          )}
        </div>

        <aside className="pos-ticket" aria-label="Booking ticket">
          <div className="ticket-top">
            <span className="ticket-label">Booking ticket</span>
            {court ? (
              <>
                <strong className="ticket-court-name">{court.name}</strong>
                <span className="small" style={{ color: 'var(--rail-muted)' }}>
                  {court.sport} · {court.format} · {dayPill(date)}
                </span>
              </>
            ) : (
              <strong className="ticket-court-name muted-on-dark">Tap open hours to start</strong>
            )}
            <ul className="ticket-hours">
              {chosen
                .sort((a, b) => a.hour - b.hour)
                .map((s) => (
                  <li key={s.id}>
                    <span className="num">{slotLabel(s.hour)}</span>
                    <span className="num">{money(s.price)}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${slotLabel(s.hour)}`}
                      onClick={() => toggle(court!, s)}
                    >
                      ×
                    </button>
                  </li>
                ))}
            </ul>
            <div className="ticket-total">
              <span>
                {chosen.length} hour{chosen.length === 1 ? '' : 's'}
              </span>
              <strong className="num" key={total}>
                {money(total)}
              </strong>
            </div>
          </div>
          <div className="ticket-form">
            <Segment
              label="Booking source"
              value={channel}
              onChange={setChannel}
              items={[
                { value: 'WALK_IN', label: 'Walk-in' },
                { value: 'PHONE', label: 'Phone call' },
              ]}
            />
            <Field
              label="Mobile number"
              hint="They get the booking pass in the Kheldim app with this number."
            >
              <span className="phone-input">
                <span className="cc">+977</span>
                <input
                  className="input num"
                  inputMode="tel"
                  placeholder="98XXXXXXXX"
                  aria-label="Mobile number"
                  maxLength={10}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                />
              </span>
            </Field>
            {regulars.length > 0 &&
              !regulars.some((r) => r.phone.endsWith(digits) && r.name === name.trim()) && (
                <div className="regulars" aria-label="Returning players">
                  {regulars.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="regular"
                      onClick={() => {
                        setName(r.name);
                        setPhone(r.phone.replace(/^\+977/, ''));
                      }}
                    >
                      <span className="avatar">{initials(r.name)}</span>
                      <span>
                        <strong>{r.name}</strong>
                        <span className="small muted" style={{ display: 'block' }}>
                          Returning · {r.bookings} booking{r.bookings === 1 ? '' : 's'}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            <Field label="Customer name">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <div className="field">
              <span>Payment now</span>
              <Segment
                label="Payment now"
                value={pay}
                onChange={setPay}
                items={[
                  { value: 'FULL', label: 'Full' },
                  { value: 'PART', label: 'Part' },
                  { value: 'LATER', label: 'Pay later' },
                ]}
              />
            </div>
            {pay === 'PART' && (
              <Field label="Amount received (NPR)">
                <input
                  className="input num"
                  type="number"
                  min={1}
                  value={part}
                  onChange={(e) => setPart(e.target.value)}
                />
              </Field>
            )}
            {pay !== 'LATER' && <MethodPicker value={method} onChange={setMethod} />}
            {showCoupon ? (
              <Field label="Coupon code" hint="The discount is applied when you confirm.">
                <input
                  className="input"
                  value={coupon}
                  onChange={(e) => setCoupon(e.target.value.toUpperCase())}
                />
              </Field>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowCoupon(true)}
              >
                + Add a coupon
              </button>
            )}
            <Button
              variant="primary"
              size="lg"
              className="kick confirm-btn"
              busy={busy}
              disabled={!ready}
              onClick={confirmBooking}
            >
              Confirm booking · {money(paidNow)} received
            </Button>
            {!ready && (
              <p className="small muted" style={{ textAlign: 'center' }}>
                {!chosen.length
                  ? 'Pick at least one open hour.'
                  : digits.length < 10
                    ? 'Enter the 10-digit mobile number.'
                    : name.trim().length < 2
                      ? 'Enter the customer name.'
                      : 'Enter the part amount (less than the total).'}
              </p>
            )}
            <p className="small muted" style={{ textAlign: 'center' }}>
              Now {clock(new Date(now).toISOString())} ·{' '}
              {live ? 'Live sync on' : 'Refreshing every minute'}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
export default function PosPage() {
  return (
    <Suspense>
      <Pos />
    </Suspense>
  );
}
