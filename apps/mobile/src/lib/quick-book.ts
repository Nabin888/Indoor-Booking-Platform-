import type { Court, Slot } from '@kheldim/domain';
import { COURTS, groupedTimeRanges, prototypeSlots, type HourSlot } from './court-prototype';

export type QuickCourt = { id: string; name: string; format: string };
export type QuickSlot = {
  id: string;
  hour: number;
  price: number;
  status: 'available' | 'booked' | 'elapsed';
};

const hourFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kathmandu',
  hour: '2-digit',
  hourCycle: 'h23',
});
/** The hour (0–23) a slot starts at, in Nepal time. */
export const nepalHour = (iso: string) => Number(hourFormat.format(new Date(iso)));

/** "5-a-side · FIFA turf" → "5A"; other formats keep their first word. */
export function courtFormat(format: string) {
  const sides = format.match(/(\d+)\s*-\s*a\s*-\s*side/i);
  if (sides) return `${sides[1]}A`;
  return format.split(/[·,]/)[0]!.trim() || 'Court';
}

/** Demo bookings run on the prototype's fixed courts; live bookings on the venue's own courts. */
export function quickCourts(demo: boolean, courts: Court[], sportId: string): QuickCourt[] {
  if (demo) return COURTS.map((court) => ({ ...court }));
  return courts
    .filter((court) => court.sportId === sportId)
    .map((court) => ({ id: court.id, name: court.name, format: courtFormat(court.format) }));
}

export const fromPrototype = (slots: HourSlot[]): QuickSlot[] =>
  slots.map((slot) => ({
    id: `${slot.courtId}-${slot.date}-${slot.hour}`,
    hour: slot.hour,
    price: slot.price,
    status: slot.status,
  }));

export function fromLive(slots: Slot[], now = Date.now()): QuickSlot[] {
  return slots.map((slot) => ({
    id: slot.id,
    hour: nepalHour(slot.startsAt),
    price: slot.price,
    status: slot.available ? 'available' : Date.parse(slot.startsAt) <= now ? 'elapsed' : 'booked',
  }));
}

export function demoSlots(courtId: string, date: string, today: string, now = new Date()) {
  return fromPrototype(prototypeSlots(courtId, date, today, now));
}

/** Pre-select 10 AM when it is free, otherwise the first free hour. */
export function defaultHours(slots: QuickSlot[]) {
  const free = slots.filter((slot) => slot.status === 'available');
  const pick = free.find((slot) => slot.hour === 10) ?? free[0];
  return pick ? [pick.hour] : [];
}

/** Keeps only hours that are still free in `slots`, in time order. */
export const keepAvailable = (hours: number[], slots: QuickSlot[]) =>
  hours
    .filter((hour) => slots.some((slot) => slot.hour === hour && slot.status === 'available'))
    .sort((a, b) => a - b);

/** "10:00 AM" for one hour, "6–8 PM" for a run, "7–8 AM, 2–3 PM" for separate hours. */
export function timeFieldLabel(hours: number[]) {
  if (!hours.length) return '';
  if (hours.length === 1) {
    const hour = hours[0]!;
    return `${hour % 12 || 12}:00 ${hour < 12 ? 'AM' : 'PM'}`;
  }
  return groupedTimeRanges(hours);
}
