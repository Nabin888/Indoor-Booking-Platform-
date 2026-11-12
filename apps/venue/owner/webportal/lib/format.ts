const npr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
/** Amounts are paisa end to end; this is the only place they become rupees. */
export const money = (paisa: number | null | undefined) =>
  paisa === null || paisa === undefined ? '—' : `NPR ${npr.format(paisa / 100)}`;
export function compact(value: number) {
  const abs = Math.abs(value);
  if (abs >= 1e7) return `${+(value / 1e7).toFixed(1)}Cr`;
  if (abs >= 1e5) return `${+(value / 1e5).toFixed(1)}L`;
  if (abs >= 1e3) return `${+(value / 1e3).toFixed(1)}K`;
  return String(Math.round(value));
}
const tz = 'Asia/Kathmandu';
const time = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
const longDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: tz,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const shortDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: tz,
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});
const dateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: tz,
  day: '2-digit',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});
const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' });
export const clock = (iso: string) => time.format(new Date(iso));
/** "7:00 – 8:00 PM" (one period when both ends share it). */
export function timeRange(start: string, end: string) {
  const [a, b] = [clock(start), clock(end)];
  const [pa, pb] = [a.slice(-2), b.slice(-2)];
  return pa === pb ? `${a.slice(0, -3)} – ${b}` : `${a} – ${b}`;
}
export const hourLabel = (h: number) => `${h % 12 || 12}:00 ${h < 12 || h === 24 ? 'AM' : 'PM'}`;
/** Hours `from` to `to`: "6–9 AM", "11 AM–1 PM", "8 PM–12 AM". */
export function spanLabel(from: number, to: number) {
  const period = (x: number) => (x % 24 < 12 ? 'AM' : 'PM');
  const n = (x: number) => x % 12 || 12;
  return period(from) === period(to)
    ? `${n(from)}–${n(to)} ${period(to)}`
    : `${n(from)} ${period(from)}–${n(to)} ${period(to)}`;
}
/** The one-hour slot starting at `h`: "6–7 AM", "11 AM–12 PM", "8–9 PM". */
export const slotLabel = (h: number) => spanLabel(h, h + 1);
/** Start hours merged into periods: [6,7,8,13,14] → "6–9 AM, 1–3 PM". */
export function periodsLabel(hours: number[]) {
  const runs: [number, number][] = [];
  for (const h of [...new Set(hours)].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && last[1] === h) last[1] = h + 1;
    else runs.push([h, h + 1]);
  }
  return runs.map(([a, b]) => spanLabel(a, b)).join(', ');
}
export const dayTitle = (key: string) => longDate.format(new Date(`${key}T12:00:00+05:45`));
export const dayPill = (key: string) =>
  shortDate.format(new Date(`${key}T12:00:00+05:45`)).replace(/,/g, '');
export const when = (iso: string | null | undefined) =>
  iso ? dateTime.format(new Date(iso)) : '—';
export const weekdayOf = (key: string) => weekday.format(new Date(`${key}T00:00:00Z`));
export const nepalToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
export const shiftDay = (key: string, days: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(
    new Date(Date.parse(`${key}T12:00:00+05:45`) + days * 86400000),
  );
export const CHANNEL = { APP: 'App', WALK_IN: 'Walk-in', PHONE: 'Phone' } as const;
export const METHOD = {
  CASH: 'Cash',
  ESEWA_QR: 'eSewa QR',
  CARD: 'Card',
  BANK: 'Bank transfer',
  ESEWA: 'eSewa (online)',
} as const;
