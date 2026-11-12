'use client';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { useAction } from '@/components/providers';
import { Button, Card, Field, PageHeader } from '@/components/ui';

type Court = { name: string; sportId: string; format: string; price: string };
const blankCourt = (n: number, sportId = 'futsal'): Court => ({
  name: `Court ${n}`,
  sportId,
  format: '5A',
  price: '1500',
});

/** Staff onboarding for venues Kheldim already has data for. The venue still goes through approval. */
export default function NewVenuePage() {
  const router = useRouter();
  const { run, busy } = useAction();
  const sports = useQuery({
    queryKey: ['catalog', 'sports'],
    queryFn: () => api<{ id: string; name: string }[]>('catalog/sports'),
  });
  const [f, setF] = useState({
    ownerName: '',
    ownerPhone: '',
    name: '',
    location: '',
    city: 'Kathmandu',
    latitude: '',
    longitude: '',
    image: '',
    amenities: 'Parking, Drinking water, Changing room',
    cancellationHours: '24',
    openingHour: '6',
    closingHour: '22',
    businessName: '',
    registrationNumber: '',
    panNumber: '',
    address: '',
    contactEmail: '',
    settlementMethod: 'ESEWA',
    settlementAccountName: '',
    settlementAccountLast4: '',
  });
  const [courts, setCourts] = useState<Court[]>([blankCourt(1)]);
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [key]: e.target.value }));
  async function submit() {
    const venue = await run(
      () =>
        api<{ id: string }>('venues', {
          body: {
            ownerName: f.ownerName,
            ownerPhone: f.ownerPhone,
            name: f.name,
            location: f.location,
            city: f.city,
            latitude: Number(f.latitude),
            longitude: Number(f.longitude),
            image: f.image,
            amenities: f.amenities
              .split(',')
              .map((a) => a.trim())
              .filter(Boolean),
            cancellationHours: Number(f.cancellationHours),
            openingHour: Number(f.openingHour),
            closingHour: Number(f.closingHour),
            courts: courts.map((c) => ({
              name: c.name,
              sportId: c.sportId,
              format: c.format,
              basePrice: Math.round(Number(c.price) * 100),
            })),
            details: {
              businessName: f.businessName,
              contactName: f.ownerName,
              contactPhone: f.ownerPhone,
              ...(f.contactEmail ? { contactEmail: f.contactEmail } : {}),
              ...(f.registrationNumber ? { registrationNumber: f.registrationNumber } : {}),
              ...(f.panNumber ? { panNumber: f.panNumber } : {}),
              address: f.address,
              settlementMethod: f.settlementMethod,
              settlementAccountName: f.settlementAccountName,
              settlementAccountLast4: f.settlementAccountLast4,
            },
          },
        }),
      'Venue submitted for review',
    );
    if (venue) router.push(`/venues/${venue.id}`);
  }
  return (
    <>
      <PageHeader
        title="Onboard a venue"
        description="Create a venue from information the owner gave you. It is saved as submitted and still needs approval before players can book it."
      />
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Card title="Owner">
          <div className="grid-2">
            <Field label="Owner name">
              <input className="input" required value={f.ownerName} onChange={set('ownerName')} />
            </Field>
            <Field label="Owner mobile" hint="Nepal number. The owner signs in to the app with it.">
              <input
                className="input num"
                required
                placeholder="98XXXXXXXX"
                value={f.ownerPhone}
                onChange={set('ownerPhone')}
              />
            </Field>
          </div>
        </Card>
        <Card title="Venue">
          <div className="stack">
            <div className="grid-2">
              <Field label="Venue name">
                <input className="input" required value={f.name} onChange={set('name')} />
              </Field>
              <Field label="City">
                <input className="input" required value={f.city} onChange={set('city')} />
              </Field>
            </div>
            <Field label="Area / landmark">
              <input className="input" required value={f.location} onChange={set('location')} />
            </Field>
            <div className="grid-3">
              <Field label="Latitude" hint="From Google Maps, e.g. 27.7172">
                <input
                  className="input num"
                  required
                  inputMode="decimal"
                  value={f.latitude}
                  onChange={set('latitude')}
                />
              </Field>
              <Field label="Longitude" hint="e.g. 85.3240">
                <input
                  className="input num"
                  required
                  inputMode="decimal"
                  value={f.longitude}
                  onChange={set('longitude')}
                />
              </Field>
              <Field label="Cancellation notice (hours)">
                <input
                  className="input num"
                  type="number"
                  min={0}
                  max={168}
                  value={f.cancellationHours}
                  onChange={set('cancellationHours')}
                />
              </Field>
            </div>
            <div className="grid-3">
              <Field label="Opens at (hour, 0–23)">
                <input
                  className="input num"
                  type="number"
                  min={0}
                  max={23}
                  value={f.openingHour}
                  onChange={set('openingHour')}
                />
              </Field>
              <Field label="Closes at (hour, 1–24)">
                <input
                  className="input num"
                  type="number"
                  min={1}
                  max={24}
                  value={f.closingHour}
                  onChange={set('closingHour')}
                />
              </Field>
              <Field label="Cover image URL" hint="Optional, https:// only">
                <input className="input" value={f.image} onChange={set('image')} />
              </Field>
            </div>
            <Field label="Amenities" hint="Comma separated">
              <input className="input" value={f.amenities} onChange={set('amenities')} />
            </Field>
          </div>
        </Card>
        <Card
          title="Courts"
          actions={
            <Button
              size="sm"
              icon="plus"
              onClick={() => setCourts((c) => [...c, blankCourt(c.length + 1, c[0]?.sportId)])}
              disabled={courts.length >= 20}
            >
              Add court
            </Button>
          }
        >
          <div className="stack" style={{ gap: 10 }}>
            {courts.map((c, i) => (
              <div key={i} className="row" style={{ alignItems: 'flex-end', flexWrap: 'nowrap' }}>
                <Field label="Name">
                  <input
                    className="input"
                    required
                    value={c.name}
                    onChange={(e) =>
                      setCourts((all) =>
                        all.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                      )
                    }
                  />
                </Field>
                <Field label="Sport">
                  <select
                    className="select"
                    value={c.sportId}
                    onChange={(e) =>
                      setCourts((all) =>
                        all.map((x, j) => (j === i ? { ...x, sportId: e.target.value } : x)),
                      )
                    }
                  >
                    {(sports.data ?? [{ id: 'futsal', name: 'Futsal' }]).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Format">
                  <input
                    className="input"
                    required
                    placeholder="5A, 7A, Indoor wooden"
                    value={c.format}
                    onChange={(e) =>
                      setCourts((all) =>
                        all.map((x, j) => (j === i ? { ...x, format: e.target.value } : x)),
                      )
                    }
                  />
                </Field>
                <Field label="Price / hour (NPR)">
                  <input
                    className="input num"
                    required
                    type="number"
                    min={100}
                    value={c.price}
                    onChange={(e) =>
                      setCourts((all) =>
                        all.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)),
                      )
                    }
                  />
                </Field>
                <Button
                  aria-label={`Remove ${c.name}`}
                  icon="x"
                  disabled={courts.length === 1}
                  onClick={() => setCourts((all) => all.filter((_, j) => j !== i))}
                />
              </div>
            ))}
          </div>
        </Card>
        <Card title="Business and settlement">
          <div className="stack">
            <div className="grid-3">
              <Field label="Registered business name">
                <input
                  className="input"
                  required
                  value={f.businessName}
                  onChange={set('businessName')}
                />
              </Field>
              <Field label="Registration no." hint="Optional">
                <input
                  className="input"
                  value={f.registrationNumber}
                  onChange={set('registrationNumber')}
                />
              </Field>
              <Field label="PAN / VAT" hint="Optional">
                <input className="input" value={f.panNumber} onChange={set('panNumber')} />
              </Field>
            </div>
            <div className="grid-2">
              <Field label="Business address">
                <input className="input" required value={f.address} onChange={set('address')} />
              </Field>
              <Field label="Contact email" hint="Optional">
                <input
                  className="input"
                  type="email"
                  value={f.contactEmail}
                  onChange={set('contactEmail')}
                />
              </Field>
            </div>
            <div className="grid-3">
              <Field label="Settlement method">
                <select
                  className="select"
                  value={f.settlementMethod}
                  onChange={set('settlementMethod')}
                >
                  <option value="ESEWA">eSewa wallet</option>
                  <option value="BANK">Bank account</option>
                </select>
              </Field>
              <Field label="Account holder name">
                <input
                  className="input"
                  required
                  value={f.settlementAccountName}
                  onChange={set('settlementAccountName')}
                />
              </Field>
              <Field
                label="Account number — last 4 digits only"
                hint="Never enter the full number here."
              >
                <input
                  className="input num"
                  required
                  inputMode="numeric"
                  maxLength={4}
                  pattern="\d{4}"
                  value={f.settlementAccountLast4}
                  onChange={set('settlementAccountLast4')}
                />
              </Field>
            </div>
          </div>
        </Card>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button onClick={() => router.back()}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>
            Submit for review
          </Button>
        </div>
      </form>
    </>
  );
}
