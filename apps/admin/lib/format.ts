const npr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const nprExact = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
/** Amounts are paisa end to end; this is the only place they become rupees. */
export const money = (paisa: number | null | undefined, exact = false) =>
  paisa === null || paisa === undefined
    ? '—'
    : `NPR ${(exact ? nprExact : npr).format(paisa / 100)}`;
export function compact(value: number) {
  const abs = Math.abs(value);
  if (abs >= 1e7) return `${+(value / 1e7).toFixed(1)}Cr`;
  if (abs >= 1e5) return `${+(value / 1e5).toFixed(1)}L`;
  if (abs >= 1e3) return `${+(value / 1e3).toFixed(1)}K`;
  return String(Math.round(value));
}
/** Compact rupees for axes and tiles (lakh/crore, as read in Nepal). */
export const moneyCompact = (paisa: number) => `NPR ${compact(paisa / 100)}`;
export const count = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : n.toLocaleString('en-IN');
export const percent = (ratio: number | null | undefined, digits = 1) =>
  ratio === null || ratio === undefined ? '—' : `${(ratio * 100).toFixed(digits)}%`;
const dateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kathmandu',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const dateOnly = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kathmandu',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});
const shortDay = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
});
export const when = (iso: string | Date | null | undefined) =>
  iso ? dateTime.format(new Date(iso)) : '—';
export const day = (iso: string | Date | null | undefined) =>
  iso ? dateOnly.format(new Date(iso)) : '—';
/** For YYYY-MM-DD keys (already Nepal calendar dates). */
export const dayKey = (key: string) => shortDay.format(new Date(`${key}T00:00:00Z`));
export function ago(iso: string | Date | null | undefined) {
  if (!iso) return '—';
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ago`;
}
export const nepalToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date());
export const nepalDaysAgo = (days: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(
    new Date(Date.now() - days * 86400000),
  );
export const titleCase = (value: string) =>
  value
    .toLowerCase()
    .split('_')
    .map((w, i) => (i === 0 ? w[0]?.toUpperCase() + w.slice(1) : w))
    .join(' ');
