import { describe, expect, it } from 'vitest';
import type { Court, Slot } from '@kheldim/domain';
import {
  courtFormat,
  defaultHours,
  fromLive,
  keepAvailable,
  quickCourts,
  timeFieldLabel,
  type QuickSlot,
} from './quick-book';

const slot = (hour: number, status: QuickSlot['status']): QuickSlot => ({
  id: `s${hour}`,
  hour,
  price: 120000,
  status,
});

describe('quick book', () => {
  it('labels court formats compactly', () => {
    expect(courtFormat('5-a-side · FIFA turf')).toBe('5A');
    expect(courtFormat('7-a-side')).toBe('7A');
    expect(courtFormat('Indoor box cricket')).toBe('Indoor box cricket');
  });

  it('uses the prototype courts in demo mode and the sport’s own courts live', () => {
    const courts: Court[] = [
      { id: 'a', name: 'Court A', sportId: 'futsal', format: '5-a-side' },
      { id: 'b', name: 'Court B', sportId: 'cricket', format: 'Box cricket' },
      { id: 'c', name: 'Court C', sportId: 'futsal', format: '7-a-side · Turf' },
    ];
    expect(quickCourts(true, courts, 'futsal').map((c) => c.format)).toEqual(['5A', '5A', '7A']);
    expect(quickCourts(false, courts, 'futsal')).toEqual([
      { id: 'a', name: 'Court A', format: '5A' },
      { id: 'c', name: 'Court C', format: '7A' },
    ]);
  });

  it('marks live slots as booked, or over once their start has passed', () => {
    const live = (hour: number, available: boolean): Slot => ({
      id: `l${hour}`,
      courtId: 'a',
      startsAt: `2026-11-01T${String(hour).padStart(2, '0')}:00:00+05:45`,
      endsAt: `2026-11-01T${String(hour + 1).padStart(2, '0')}:00:00+05:45`,
      price: 100000,
      available,
    });
    const now = Date.parse('2026-11-01T09:30:00+05:45');
    expect(fromLive([live(8, false), live(10, false), live(11, true)], now)).toEqual([
      { id: 'l8', hour: 8, price: 100000, status: 'elapsed' },
      { id: 'l10', hour: 10, price: 100000, status: 'booked' },
      { id: 'l11', hour: 11, price: 100000, status: 'available' },
    ]);
  });

  it('defaults to 10 AM when free, else the first free hour', () => {
    expect(defaultHours([slot(9, 'available'), slot(10, 'available')])).toEqual([10]);
    expect(defaultHours([slot(9, 'booked'), slot(10, 'booked'), slot(11, 'available')])).toEqual([
      11,
    ]);
    expect(defaultHours([slot(9, 'booked')])).toEqual([]);
  });

  it('drops hours that are no longer free and keeps them in order', () => {
    const slots = [slot(9, 'available'), slot(10, 'booked'), slot(11, 'available')];
    expect(keepAvailable([11, 10, 9], slots)).toEqual([9, 11]);
  });

  it('labels the time field for one, consecutive and separate hours', () => {
    expect(timeFieldLabel([])).toBe('');
    expect(timeFieldLabel([10])).toBe('10:00 AM');
    expect(timeFieldLabel([18, 19])).toBe('6–8 PM');
    expect(timeFieldLabel([7, 14])).toBe('7–8 AM, 2–3 PM');
  });
});
