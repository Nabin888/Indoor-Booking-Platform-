'use client';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api } from '@/lib/client';
import { CHANNEL, dayTitle, money, nepalToday, shiftDay, slotLabel } from '@/lib/format';
import type { CalendarCourt } from '@/lib/types';
import { usePos } from '@/components/providers';
import { useSportFilter } from '@/components/sport-filter';
import { Button, Empty, Failed, Head, Loading } from '@/components/ui';

function Calendar() {
  const router = useRouter();
  const params = useSearchParams();
  const { venue } = usePos();
  const [date, setDate] = useState(params.get('date') ?? nepalToday());
  const cal = useQuery({
    queryKey: ['calendar', venue.id, date],
    queryFn: () =>
      api<CalendarCourt[]>(`venues/${encodeURIComponent(venue.id)}/calendar?date=${date}`),
    refetchInterval: 60000,
    placeholderData: (p) => p,
  });
  const { shown: courts, filter } = useSportFilter(cal.data ?? []);
  const hours = [...new Set(courts.flatMap((c) => c.slots.map((s) => s.hour)))].sort(
    (a, b) => a - b,
  );
  return (
    <>
      <Head
        title="Booking calendar"
        subtitle={`${dayTitle(date)} · tap a free hour to book it at the counter`}
        actions={
          <>
            <Button
              icon="left"
              aria-label="Previous day"
              onClick={() => setDate(shiftDay(date, -1))}
            />
            <input
              className="input"
              style={{ width: 170 }}
              type="date"
              aria-label="Day"
              value={date}
              onChange={(e) => e.target.value && setDate(e.target.value)}
            />
            <Button icon="right" aria-label="Next day" onClick={() => setDate(shiftDay(date, 1))} />
            <Button onClick={() => setDate(nepalToday())}>Today</Button>
          </>
        }
      />
      <div className="row" style={{ marginBottom: 12, gap: 16 }}>
        {filter}
        {[
          ['Free', 'slot free'],
          ['Booked', 'slot booked'],
          ['Awaiting payment', 'slot booked awaiting'],
          ['Blocked', 'slot blocked'],
        ].map(([label, cls]) => (
          <span key={label} className="row small" style={{ gap: 6 }}>
            <span
              className={cls}
              style={{ width: 18, height: 14, minHeight: 0, padding: 0, display: 'inline-block' }}
              aria-hidden
            />
            {label}
          </span>
        ))}
      </div>
      {cal.error ? (
        <div className="card">
          <Failed error={cal.error} retry={() => cal.refetch()} />
        </div>
      ) : !cal.data ? (
        <div className="card">
          <Loading rows={8} />
        </div>
      ) : !courts.length || !hours.length ? (
        <div className="card">
          <Empty title="No bookable hours on this day">
            Set opening hours under Settings, or check that courts are active.
          </Empty>
        </div>
      ) : (
        <div
          className="cal"
          style={{
            gridTemplateColumns: `112px repeat(${courts.length}, minmax(150px, 1fr))`,
            opacity: cal.isPlaceholderData ? 0.6 : 1,
          }}
        >
          <div className="h">Time</div>
          {courts.map((c) => (
            <div
              key={c.id}
              className="h"
              style={{ flexDirection: 'column', alignItems: 'flex-start' }}
            >
              {c.name}
              <span className="small muted" style={{ fontWeight: 400 }}>
                {c.sport} · {c.format} · {money(c.basePrice)}/h
              </span>
            </div>
          ))}
          {hours.map((h) => (
            <div key={h} style={{ display: 'contents' }}>
              <div className="h num">{slotLabel(h)}</div>
              {courts.map((c) => {
                const s = c.slots.find((x) => x.hour === h);
                if (!s) return <div key={c.id} />;
                if (s.state === 'BOOKED' && s.booking)
                  return (
                    <div key={c.id}>
                      <button
                        className={[
                          'slot',
                          'booked',
                          s.booking.state === 'AWAITING_PAYMENT' && 'awaiting',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        onClick={() => router.push(`/bookings/${s.booking!.id}`)}
                      >
                        <strong style={{ display: 'block' }}>{s.booking.customerName}</strong>
                        <span className="muted">
                          {CHANNEL[s.booking.channel as keyof typeof CHANNEL]} ·{' '}
                          {s.booking.paymentState.toLowerCase()}
                        </span>
                      </button>
                    </div>
                  );
                if (s.state === 'BLOCKED')
                  return (
                    <div key={c.id}>
                      <div className="slot blocked" title={s.blockReason ?? 'Blocked'}>
                        {s.blockReason ?? 'Blocked'}
                      </div>
                    </div>
                  );
                if (s.state === 'PAST')
                  return (
                    <div key={c.id}>
                      <div className="slot past">—</div>
                    </div>
                  );
                return (
                  <div key={c.id}>
                    <button
                      className="slot free"
                      aria-label={`Book ${c.name}, ${slotLabel(h)}`}
                      onClick={() =>
                        router.push(
                          `/pos?date=${date}&court=${encodeURIComponent(c.id)}&slot=${s.id}`,
                        )
                      }
                    >
                      <span className="muted">Free · {money(s.price)}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
export default function CalendarPage() {
  return (
    <Suspense>
      <Calendar />
    </Suspense>
  );
}
