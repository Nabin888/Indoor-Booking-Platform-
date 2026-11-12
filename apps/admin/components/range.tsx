'use client';
import { useState } from 'react';
import { nepalDaysAgo, nepalToday } from '@/lib/format';
import { Button } from './ui';

export type Range = { from: string; to: string; preset: string };
const PRESETS = [
  { key: '7d', label: 'Last 7 days', days: 6 },
  { key: '30d', label: 'Last 30 days', days: 29 },
  { key: '90d', label: 'Last 90 days', days: 89 },
];
export const defaultRange = (): Range => ({
  from: nepalDaysAgo(29),
  to: nepalToday(),
  preset: '30d',
});
/** Date range first, in one row above everything it scopes. Dates are Nepal calendar days. */
export function RangePicker({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  const [custom, setCustom] = useState(value.preset === 'custom');
  return (
    <div className="row" role="group" aria-label="Date range">
      {PRESETS.map((p) => (
        <Button
          key={p.key}
          size="sm"
          variant={value.preset === p.key ? 'primary' : 'default'}
          aria-pressed={value.preset === p.key}
          onClick={() => {
            setCustom(false);
            onChange({ from: nepalDaysAgo(p.days), to: nepalToday(), preset: p.key });
          }}
        >
          {p.label}
        </Button>
      ))}
      <Button
        size="sm"
        variant={custom ? 'primary' : 'default'}
        aria-pressed={custom}
        onClick={() => setCustom(true)}
      >
        Custom
      </Button>
      {custom && (
        <>
          <input
            className="input"
            style={{ height: 30, width: 150 }}
            type="date"
            aria-label="From"
            value={value.from}
            max={value.to}
            onChange={(e) =>
              e.target.value && onChange({ ...value, from: e.target.value, preset: 'custom' })
            }
          />
          <span className="muted">to</span>
          <input
            className="input"
            style={{ height: 30, width: 150 }}
            type="date"
            aria-label="To"
            value={value.to}
            min={value.from}
            max={nepalToday()}
            onChange={(e) =>
              e.target.value && onChange({ ...value, to: e.target.value, preset: 'custom' })
            }
          />
        </>
      )}
    </div>
  );
}
