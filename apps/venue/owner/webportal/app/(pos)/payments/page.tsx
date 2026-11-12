'use client';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api, query } from '@/lib/client';
import { METHOD, money, nepalToday, shiftDay, timeRange, when } from '@/lib/format';
import type { BookingRow } from '@/lib/types';
import { CollectDialog } from '@/components/collect';
import { usePos } from '@/components/providers';
import { Button, Card, Empty, Failed, Head, Loading } from '@/components/ui';

type Ledger = {
  total: number;
  byMethod: Record<string, number>;
  rows: {
    id: string;
    at: string;
    kind: string;
    method: string;
    amount: number;
    bookingId: string;
    code: string;
    customerName: string;
    courtName: string;
    note: string | null;
  }[];
};

function Payments() {
  const router = useRouter();
  const params = useSearchParams();
  const { venue } = usePos();
  const [from, setFrom] = useState(params.get('from') ?? shiftDay(nepalToday(), -6));
  const [to, setTo] = useState(params.get('to') ?? nepalToday());
  const [collect, setCollect] = useState<BookingRow | null>(null);
  const ledger = useQuery({
    queryKey: ['payments', venue.id, from, to],
    queryFn: () =>
      api<Ledger>(`venues/${encodeURIComponent(venue.id)}/payments${query({ from, to })}`),
    placeholderData: (p) => p,
  });
  // Balances still due on upcoming and today's bookings.
  const due = useQuery({
    queryKey: ['due', venue.id],
    queryFn: () =>
      api<{ rows: BookingRow[] }>(
        `venues/${encodeURIComponent(venue.id)}/bookings${query({ from: shiftDay(nepalToday(), -7), to: shiftDay(nepalToday(), 14) })}`,
      ),
  });
  const balances = (due.data?.rows ?? []).filter((b) => b.outstanding > 0);
  return (
    <>
      <Head
        title="Billing & payments"
        subtitle="Everything received for this venue: online advances through Kheldim and money taken at the counter."
        actions={
          <>
            <input
              className="input"
              style={{ width: 160 }}
              type="date"
              aria-label="From"
              value={from}
              max={to}
              onChange={(e) => e.target.value && setFrom(e.target.value)}
            />
            <span className="muted">to</span>
            <input
              className="input"
              style={{ width: 160 }}
              type="date"
              aria-label="To"
              value={to}
              min={from}
              onChange={(e) => e.target.value && setTo(e.target.value)}
            />
          </>
        }
      />
      {ledger.error ? (
        <div className="card">
          <Failed error={ledger.error} retry={() => ledger.refetch()} />
        </div>
      ) : !ledger.data ? (
        <div className="card">
          <Loading />
        </div>
      ) : (
        <div className="stack">
          <div className="kpis">
            <div className="card kpi">
              <span>
                <span className="label">Total received</span>
                <span className="value num" style={{ display: 'block' }}>
                  {money(ledger.data.total)}
                </span>
              </span>
            </div>
            {Object.entries(ledger.data.byMethod).map(([m, amount]) => (
              <div key={m} className="card kpi">
                <span>
                  <span className="label">{METHOD[m as keyof typeof METHOD] ?? m}</span>
                  <span className="value num" style={{ display: 'block' }}>
                    {money(amount)}
                  </span>
                </span>
              </div>
            ))}
          </div>
          <div className="grid-main" style={{ alignItems: 'start' }}>
            <Card title="Payments received" pad={false}>
              {ledger.data.rows.length ? (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Customer</th>
                        <th>Booking</th>
                        <th>How</th>
                        <th className="right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledger.data.rows.map((r) => (
                        <tr key={r.id} onClick={() => router.push(`/bookings/${r.bookingId}`)}>
                          <td className="num">{when(r.at)}</td>
                          <td>
                            {r.customerName}
                            <div className="small muted">{r.courtName}</div>
                          </td>
                          <td className="num">{r.code}</td>
                          <td>
                            {METHOD[r.method as keyof typeof METHOD] ?? r.method}
                            <div className="small muted">
                              {r.kind === 'ONLINE' ? 'Paid in app' : 'At counter'}
                              {r.note ? ` · ${r.note}` : ''}
                            </div>
                          </td>
                          <td className="right num">
                            <strong>{money(r.amount)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty title="No payments in this period" />
              )}
            </Card>
            <Card title="Balances to collect">
              {!due.data ? (
                <Loading rows={3} />
              ) : balances.length ? (
                <div className="stack" style={{ gap: 10 }}>
                  {balances.map((b) => (
                    <div
                      key={b.id}
                      className="spread"
                      style={{ borderBottom: '1px solid var(--border)', paddingBottom: 8 }}
                    >
                      <span>
                        <strong style={{ fontWeight: 600 }}>{b.customerName}</strong>
                        <span className="small muted" style={{ display: 'block' }}>
                          {b.courtName} · {when(b.startsAt).split(',')[0]}{' '}
                          {timeRange(b.startsAt, b.endsAt)}
                        </span>
                      </span>
                      <Button size="sm" variant="primary" onClick={() => setCollect(b)}>
                        Collect {money(b.outstanding)}
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty title="Nothing outstanding">
                  All recent and upcoming bookings are fully paid.
                </Empty>
              )}
            </Card>
          </div>
        </div>
      )}
      {collect && (
        <CollectDialog
          bookingId={collect.id}
          due={collect.outstanding}
          onClose={() => setCollect(null)}
        />
      )}
    </>
  );
}
export default function PaymentsPage() {
  return (
    <Suspense>
      <Payments />
    </Suspense>
  );
}
