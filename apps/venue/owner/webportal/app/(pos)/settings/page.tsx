'use client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, session } from '@/lib/client';
import { hourLabel } from '@/lib/format';
import { useAction, usePos } from '@/components/providers';
import { Button, Card, Failed, Field, Head, Loading } from '@/components/ui';

type Venue = {
  venue: {
    name: string;
    location: string;
    city: string;
    openingHour: number | null;
    closingHour: number | null;
    cancellationHours: number;
    amenities: string[];
  };
};
const ROLE = { OWNER: 'Owner', MANAGER: 'Manager', CASHIER: 'Cashier' } as const;

export default function SettingsPage() {
  const { venue, me, can } = usePos();
  const { run, busy } = useAction();
  const data = useQuery({
    queryKey: ['courts', venue.id],
    queryFn: () => api<Venue>(`venues/${encodeURIComponent(venue.id)}/courts`),
  });
  const [f, setF] = useState({
    openingHour: 6,
    closingHour: 22,
    cancellationHours: 24,
    amenities: '',
  });
  useEffect(() => {
    const v = data.data?.venue;
    if (v)
      setF({
        openingHour: v.openingHour ?? 6,
        closingHour: v.closingHour ?? 21,
        cancellationHours: v.cancellationHours,
        amenities: v.amenities.join(', '),
      });
  }, [data.data]);
  const hours = Array.from({ length: 25 }, (_, h) => h);
  return (
    <>
      <Head
        title="Settings"
        subtitle={`${venue.name} · signed in as ${me.name} (${ROLE[venue.role]})`}
      />
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <Card title="Venue hours and policy">
          {data.error ? (
            <Failed error={data.error} />
          ) : !data.data ? (
            <Loading rows={4} />
          ) : (
            <div className="stack" style={{ gap: 14 }}>
              <div className="grid-2">
                <Field label="Opens at">
                  <select
                    className="select"
                    disabled={!can('MANAGER')}
                    value={f.openingHour}
                    onChange={(e) => setF({ ...f, openingHour: Number(e.target.value) })}
                  >
                    {hours.slice(0, 24).map((h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Closes at">
                  <select
                    className="select"
                    disabled={!can('MANAGER')}
                    value={f.closingHour}
                    onChange={(e) => setF({ ...f, closingHour: Number(e.target.value) })}
                  >
                    {hours.slice(1).map((h) => (
                      <option key={h} value={h}>
                        {h === 24 ? 'Midnight' : hourLabel(h)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field
                label="Free cancellation notice (hours)"
                hint="Players can cancel app bookings up to this many hours before play."
              >
                <input
                  className="input num"
                  type="number"
                  min={0}
                  max={168}
                  disabled={!can('MANAGER')}
                  value={f.cancellationHours}
                  onChange={(e) => setF({ ...f, cancellationHours: Number(e.target.value) })}
                />
              </Field>
              <Field label="Amenities" hint="Comma separated, shown to players">
                <input
                  className="input"
                  disabled={!can('MANAGER')}
                  value={f.amenities}
                  onChange={(e) => setF({ ...f, amenities: e.target.value })}
                />
              </Field>
              {can('MANAGER') && (
                <div>
                  <Button
                    variant="primary"
                    busy={busy}
                    disabled={f.closingHour <= f.openingHour}
                    onClick={() =>
                      run(
                        () =>
                          api(`venues/${encodeURIComponent(venue.id)}`, {
                            method: 'PATCH',
                            body: {
                              openingHour: f.openingHour,
                              closingHour: f.closingHour,
                              cancellationHours: f.cancellationHours,
                              amenities: f.amenities
                                .split(',')
                                .map((a) => a.trim())
                                .filter(Boolean),
                            },
                          }),
                        'Settings saved. New hours apply to bookable slots from now on.',
                      )
                    }
                  >
                    Save settings
                  </Button>
                </div>
              )}
              <p className="small muted">
                To change the venue name, address or photos, contact Kheldim support so the listing
                can be re-verified.
              </p>
            </div>
          )}
        </Card>
        <Card title="Your account">
          <div className="stack" style={{ gap: 12 }}>
            <div>
              <strong>{me.name}</strong>
              <div className="muted num">{me.phone}</div>
            </div>
            <Button
              icon="logout"
              onClick={async () => {
                await session('logout').catch(() => undefined);
                window.location.assign('/login');
              }}
            >
              Sign out
            </Button>
          </div>
        </Card>
      </div>
    </>
  );
}
