import { basisPoints, nepalDate } from '@kheldim/domain';

export const COURTS = [
  { id: 'court-1', name: 'Court 1', format: '5A' },
  { id: 'court-2', name: 'Court 2', format: '5A' },
  { id: 'court-3', name: 'Court 3', format: '7A' },
] as const;
export const GEAR = [
  { id: 'boots', name: 'Boots', icon: 'footsteps-outline', price: 20000 },
  { id: 'gloves', name: 'Gloves', icon: 'hand-left-outline', price: 15000 },
  { id: 'jersey', name: 'Jersey', icon: 'shirt-outline', price: 25000 },
  { id: 'shorts', name: 'Shorts', icon: 'body-outline', price: 12000 },
  { id: 'socks', name: 'Socks', icon: 'walk-outline', price: 8000 },
] as const;
export type GearId = (typeof GEAR)[number]['id'];
export type HourSlot = {
  courtId: string;
  date: string;
  hour: number;
  price: number;
  available: boolean;
  status: 'available' | 'booked' | 'elapsed';
};
export type CourtPrototype = {
  courtId: string;
  date: string;
  referenceDate: string;
  hours: number[];
  quantities: Record<GearId, number>;
  notice: string;
};
export type CourtAction = (
  | { type: 'slot'; hour: number }
  | { type: 'clear' }
  | { type: 'court'; id: string }
  | { type: 'date'; date: string }
  | { type: 'refresh' }
  | { type: 'gear'; id: GearId; change: number }
) & { now?: Date };
const hourPrices = [
  120000, 120000, 120000, 120000, 120000, 150000, 150000, 150000, 160000, 160000, 180000, 180000,
  200000, 200000, 210000,
];

// Mock availability only; these selections never create reservations.
export function prototypeSlots(
  courtId: string,
  date: string,
  referenceDate: string,
  now = new Date(),
): HourSlot[] {
  const booked = new Set(
    courtId === 'court-1' ? [8, 12, 17] : courtId === 'court-3' ? [9, 12, 15, 17] : [12, 17],
  );
  const dayOffset = Math.round(
    (Date.parse(`${date}T00:00:00+05:45`) - Date.parse(`${referenceDate}T00:00:00+05:45`)) /
      86400000,
  );
  if (((dayOffset % 3) + 3) % 3 === 1) booked.add(8);
  return Array.from({ length: 15 }, (_, i) => {
    const hour = i + 6;
    const elapsed =
      Date.parse(`${date}T${String(hour).padStart(2, '0')}:00:00+05:45`) <= now.getTime();
    const status = elapsed ? 'elapsed' : booked.has(hour) ? 'booked' : 'available';
    return {
      courtId,
      date,
      hour,
      price: hourPrices[i]!,
      available: status === 'available',
      status,
    };
  });
}
export function timeRange(start: number, end: number): string {
  const first = start % 12 || 12;
  const last = end % 12 || 12;
  const firstPeriod = start < 12 ? 'AM' : 'PM';
  const lastPeriod = end < 12 ? 'AM' : 'PM';
  return `${first}${firstPeriod === lastPeriod ? '' : ` ${firstPeriod}`}–${last} ${lastPeriod}`;
}
export function slotRange(hour: number): string {
  return timeRange(hour, hour + 1);
}
export function groupedTimeRanges(hours: number[]): string {
  const sorted = [...new Set(hours)].sort((a, b) => a - b);
  const ranges: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i]!;
    let end = start + 1;
    while (sorted[i + 1] === end) {
      end++;
      i++;
    }
    ranges.push(timeRange(start, end));
  }
  return ranges.join(', ');
}
export function durationLabel(minutes: number): string {
  return `${minutes / 60} ${minutes === 60 ? 'hour' : 'hours'}`;
}
const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kathmandu',
  weekday: 'short',
  day: '2-digit',
  month: 'short',
});
export function bookingDateLabel(date: string, now = new Date()): string {
  const parts = dateFormatter.formatToParts(new Date(`${date}T12:00:00+05:45`));
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${date === nepalDate(now) ? 'Today, ' : ''}${part('weekday')}, ${part('day')} ${part('month')}`;
}
const npr = new Intl.NumberFormat('en-NP', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const wholeNpr = new Intl.NumberFormat('en-NP', { maximumFractionDigits: 0 });
export function formatNpr(paisa: number): string {
  return `NPR ${(paisa % 100 ? npr : wholeNpr).format(paisa / 100)}`;
}
export function selectedSlots(state: CourtPrototype, slots: HourSlot[]): HourSlot[] {
  return slots.filter((slot) => slot.available && state.hours.includes(slot.hour));
}
export function prototypeTotals(selected: HourSlot[], quantities: CourtPrototype['quantities']) {
  const court = selected.reduce((sum, slot) => sum + slot.price, 0);
  const gear = GEAR.reduce((sum, item) => sum + item.price * quantities[item.id], 0);
  const total = court + gear;
  const advance = basisPoints(total, 800);
  return { court, gear, total, advance, remaining: total - advance };
}
/** Opening state; `start` may be one hour or several (from Quick Book). Taken hours are dropped. */
export function initialCourtPrototype(
  date: string,
  referenceDate: string,
  start: number | readonly number[] | null = null,
  now = new Date(),
  court = 'court-2',
): CourtPrototype {
  const courtId = COURTS.some((c) => c.id === court) ? court : 'court-2';
  const slots = prototypeSlots(courtId, date, referenceDate, now);
  const wanted = start === null ? [] : typeof start === 'number' ? [start] : start;
  const hours = [...new Set(wanted)]
    .filter((hour) => slots.some((s) => s.hour === hour && s.available))
    .sort((a, b) => a - b);
  return {
    courtId,
    date,
    referenceDate,
    hours,
    quantities: { boots: 0, gloves: 0, jersey: 0, shorts: 0, socks: 0 },
    notice: '',
  };
}
export function courtPrototypeReducer(state: CourtPrototype, action: CourtAction): CourtPrototype {
  if (action.type === 'clear') return { ...state, hours: [], notice: '' };
  if (action.type === 'gear')
    return {
      ...state,
      quantities: {
        ...state.quantities,
        [action.id]: Math.max(0, Math.min(10, state.quantities[action.id] + action.change)),
      },
    };
  const now = action.now ?? new Date();
  if (action.type === 'slot') {
    const slot = prototypeSlots(state.courtId, state.date, state.referenceDate, now).find(
      (s) => s.hour === action.hour,
    );
    if (!slot?.available)
      return {
        ...state,
        notice: `${slot ? slotRange(slot.hour) : 'That hour'} is ${slot?.status === 'elapsed' ? 'elapsed' : 'booked or unavailable'}. Choose another hour.`,
      };
    const hours = state.hours.includes(action.hour)
      ? state.hours.filter((h) => h !== action.hour)
      : [...state.hours, action.hour].sort((a, b) => a - b);
    return { ...state, hours, notice: '' };
  }
  const next =
    action.type === 'court'
      ? { ...state, courtId: action.id }
      : action.type === 'date'
        ? { ...state, date: action.date }
        : state;
  const slots = prototypeSlots(next.courtId, next.date, next.referenceDate, now);
  const removed = state.hours.filter(
    (hour) => !slots.some((slot) => slot.hour === hour && slot.available),
  );
  if (!removed.length) return action.type === 'refresh' ? state : { ...next, notice: '' };
  const hours = state.hours.filter((h) => !removed.includes(h));
  return {
    ...next,
    hours,
    notice: `Removed ${groupedTimeRanges(removed)}: unavailable for this court, date or time.${hours.length ? ' Other selected hours are kept.' : ' Choose another time.'}`,
  };
}
