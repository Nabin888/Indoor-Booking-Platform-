'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, download, query } from '@/lib/client';
import { CHANNEL, METHOD, compact, hourLabel, money, nepalToday, shiftDay } from '@/lib/format';
import { WeekChart } from '@/components/charts';
import { usePos } from '@/components/providers';
import { Button, Card, Empty, Failed, Head, Loading, Segment } from '@/components/ui';

type Report = {
  totals: {
    bookings: number;
    revenue: number;
    collected: number;
    discounts: number;
    commission: number;
  };
  daily: { date: string; bookings: number; revenue: number }[];
  byCourt: { court: string; bookings: number; hours: number; revenue: number }[];
  byChannel: { channel: 'APP' | 'WALK_IN' | 'PHONE'; bookings: number; revenue: number }[];
  byHour: { hour: number; bookings: number }[];
  collectedByMethod: Record<string, number>;
};

function Bars({ rows }: { rows: { label: string; value: number; text: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <Empty title="No data in this period" />;
  return (
    <div className="stack" style={{ gap: 10 }}>
      {rows.map((r) => (
        <div
          key={r.label}
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 1fr 110px',
            gap: 10,
            alignItems: 'center',
          }}
        >
          <span>{r.label}</span>
          <span style={{ height: 14, background: 'var(--surface-2)', borderRadius: 4 }}>
            <span
              style={{
                display: 'block',
                height: '100%',
                width: `${(r.value / max) * 100}%`,
                background: '#16a34a',
                borderRadius: '0 4px 4px 0',
              }}
            />
          </span>
          <span className="num small" style={{ textAlign: 'right' }}>
            {r.text}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function ReportsPage() {
  const { venue, toast } = usePos();
  const [range, setRange] = useState<'7' | '30' | '90'>('30');
  const to = nepalToday();
  const from = shiftDay(to, -(Number(range) - 1));
  const [metric, setMetric] = useState<'revenue' | 'bookings'>('revenue');
  const report = useQuery({
    queryKey: ['report', venue.id, from, to],
    queryFn: () =>
      api<Report>(`venues/${encodeURIComponent(venue.id)}/reports${query({ from, to })}`),
    placeholderData: (p) => p,
  });
  const r = report.data;
  return (
    <>
      <Head
        title="Reports"
        subtitle="Bookings played at your venue in the period (by game date)."
        actions={
          <>
            <Segment
              label="Period"
              value={range}
              onChange={setRange}
              items={[
                { value: '7', label: '7 days' },
                { value: '30', label: '30 days' },
                { value: '90', label: '90 days' },
              ]}
            />
            <Button
              icon="download"
              onClick={() =>
                download(
                  `venues/${encodeURIComponent(venue.id)}/reports/export${query({ from, to })}`,
                ).catch((e: Error) => toast(e.message, 'error'))
              }
            >
              Export CSV
            </Button>
          </>
        }
      />
      {report.error ? (
        <div className="card">
          <Failed error={report.error} retry={() => report.refetch()} />
        </div>
      ) : !r ? (
        <div className="card">
          <Loading />
        </div>
      ) : (
        <div className="stack">
          <div className="kpis">
            <div className="card kpi">
              <span>
                <span className="label">Bookings</span>
                <span className="value num" style={{ display: 'block' }}>
                  {r.totals.bookings}
                </span>
              </span>
            </div>
            <div className="card kpi">
              <span>
                <span className="label">Booking value</span>
                <span className="value num" style={{ display: 'block' }}>
                  {money(r.totals.revenue)}
                </span>
              </span>
            </div>
            <div className="card kpi">
              <span>
                <span className="label">Money received</span>
                <span className="value num" style={{ display: 'block' }}>
                  {money(r.totals.collected)}
                </span>
              </span>
            </div>
            <div className="card kpi">
              <span>
                <span className="label">Kheldim commission</span>
                <span className="value num" style={{ display: 'block' }}>
                  {money(r.totals.commission)}
                </span>
              </span>
            </div>
          </div>
          <section className="card">
            <div className="spread" style={{ padding: '18px 20px 0' }}>
              <h2 className="card-title">Per day</h2>
              <Segment
                label="Measure"
                value={metric}
                onChange={setMetric}
                items={[
                  { value: 'revenue', label: 'Booking value' },
                  { value: 'bookings', label: 'Bookings' },
                ]}
              />
            </div>
            <div style={{ padding: '6px 14px 10px' }}>
              {r.daily.length > 31 ? (
                <Bars
                  rows={r.daily
                    .filter((d) => d[metric] > 0)
                    .map((d) => ({
                      label: d.date,
                      value: d[metric],
                      text: metric === 'revenue' ? money(d.revenue) : String(d.bookings),
                    }))}
                />
              ) : (
                <WeekChart
                  data={r.daily.map((d) => ({ date: d.date, value: d[metric] }))}
                  highlight={to}
                  format={(v) => (metric === 'revenue' ? compact(v / 100) : String(v))}
                  axis={(v) => (metric === 'revenue' ? compact(v / 100) : String(v))}
                />
              )}
            </div>
          </section>
          <div className="grid-3">
            <Card title="By court">
              <Bars
                rows={r.byCourt.map((c) => ({
                  label: c.court,
                  value: c.revenue,
                  text: `${money(c.revenue)} · ${c.hours} h`,
                }))}
              />
            </Card>
            <Card title="By source">
              <Bars
                rows={r.byChannel.map((c) => ({
                  label: CHANNEL[c.channel],
                  value: c.bookings,
                  text: `${c.bookings} · ${money(c.revenue)}`,
                }))}
              />
            </Card>
            <Card title="Busiest hours">
              <Bars
                rows={r.byHour.map((h) => ({
                  label: hourLabel(h.hour),
                  value: h.bookings,
                  text: `${h.bookings} hours booked`,
                }))}
              />
            </Card>
          </div>
          <Card title="Money received by method">
            <Bars
              rows={Object.entries(r.collectedByMethod).map(([m, v]) => ({
                label: METHOD[m as keyof typeof METHOD] ?? m,
                value: v,
                text: money(v),
              }))}
            />
          </Card>
        </div>
      )}
    </>
  );
}
