'use client';
import { useState } from 'react';
import { Segment } from '@/components/ui';

/** "All sports / Futsal / Basketball …" filter, shown only when a venue has courts in 2+ sports. */
export function useSportFilter<T extends { sportId: string; sport: string }>(courts: T[]) {
  const [sport, setSport] = useState('');
  const sports = [...new Map(courts.map((c) => [c.sportId, c.sport])).entries()];
  const active = sports.some(([id]) => id === sport) ? sport : '';
  const shown = active ? courts.filter((c) => c.sportId === active) : courts;
  const filter =
    sports.length > 1 ? (
      <Segment
        label="Sport"
        value={active}
        onChange={setSport}
        items={[
          { value: '', label: 'All sports' },
          ...sports.map(([value, label]) => ({ value, label })),
        ]}
      />
    ) : null;
  return { shown, filter };
}
