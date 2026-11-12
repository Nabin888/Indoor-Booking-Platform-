import * as Crypto from 'expo-crypto';
import type {
  BookingDetail,
  BookingRow,
  CalendarCourt,
  Dashboard,
  PriceRule,
} from '@kheldim/domain';
import { apiRequest } from '../lib/gateway';

/** Same owner API as the web POS (`/api/v1/owner/*`); the server enforces venue roles. */
export type Role = 'OWNER' | 'MANAGER' | 'CASHIER';
export type Workspace = {
  id: string;
  name: string;
  city: string;
  location: string;
  image: string;
  status: string;
  role: Role;
};
export type Method = 'CASH' | 'ESEWA_QR' | 'CARD' | 'BANK';
export type Court = {
  id: string;
  name: string;
  format: string;
  sport: { id: string; name: string };
  basePrice: number;
  active: boolean;
  blocks: { startsAt: string; reason: string | null }[];
};
export type VenueSettings = {
  name: string;
  image: string;
  openingHour: number | null;
  closingHour: number | null;
  cancellationHours: number;
  amenities: string[];
};
export type Ledger = {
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
export type Customer = {
  id: string;
  name: string;
  phone: string;
  bookings: number;
  spent: number;
  lastVisit: string;
  channels: string[];
};
export type Report = {
  totals: {
    bookings: number;
    revenue: number;
    collected: number;
    discounts: number;
    commission: number;
  };
  daily: { date: string; bookings: number; revenue: number }[];
  byCourt: { court: string; bookings: number; hours: number; revenue: number }[];
  byChannel: { channel: string; bookings: number; revenue: number }[];
  byHour: { hour: number; bookings: number }[];
  collectedByMethod: Record<string, number>;
};
export type Offer = {
  id: string;
  code: string;
  name: string;
  type: 'PERCENTAGE' | 'FIXED';
  value: number;
  maxDiscount: number | null;
  startsAt: string;
  endsAt: string;
  totalLimit: number | null;
  state: string;
  redemptions: number;
  discountGiven: number;
};
export type Staff = {
  userId: string;
  name: string;
  phone: string;
  role: 'MANAGER' | 'CASHIER';
  addedAt: string;
};

const v = (id: string) => `/owner/venues/${encodeURIComponent(id)}`;
const json = (method: string, body?: unknown) => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});
export const ownerApi = {
  workspaces: () => apiRequest<Workspace[]>('/owner/workspaces'),
  dashboard: (venueId: string, date: string) =>
    apiRequest<Dashboard>(`${v(venueId)}/dashboard?date=${date}`),
  calendar: (venueId: string, date: string) =>
    apiRequest<CalendarCourt[]>(`${v(venueId)}/calendar?date=${date}`),
  bookings: (
    venueId: string,
    params: { date?: string; from?: string; to?: string; state?: string; search?: string },
  ) => {
    const q = new URLSearchParams(
      Object.entries(params).filter(([, x]) => !!x) as [string, string][],
    ).toString();
    return apiRequest<{ total: number; rows: BookingRow[] }>(
      `${v(venueId)}/bookings${q ? `?${q}` : ''}`,
    );
  },
  booking: (id: string) => apiRequest<BookingDetail>(`/owner/bookings/${id}`),
  counterBooking: (
    venueId: string,
    body: {
      slotIds: string[];
      customerName: string;
      customerPhone: string;
      channel: 'WALK_IN' | 'PHONE';
      paidNow: number;
      method: Method;
      couponCode?: string;
    },
    key = Crypto.randomUUID(),
  ) =>
    apiRequest<BookingDetail>(`${v(venueId)}/counter-bookings`, {
      ...json('POST', { ...body, equipment: [] }),
      headers: { 'Idempotency-Key': key },
    }),
  collect: (id: string, amount: number, method: Method) =>
    apiRequest<BookingDetail>(`/owner/bookings/${id}/payments`, json('POST', { amount, method })),
  checkIn: (id: string) =>
    apiRequest<BookingDetail>(`/owner/bookings/${id}/check-in`, json('POST')),
  cancel: (id: string, reason: string) =>
    apiRequest<BookingDetail>(`/owner/bookings/${id}/cancel`, json('POST', { reason })),
  payments: (venueId: string, from: string, to: string) =>
    apiRequest<Ledger>(`${v(venueId)}/payments?from=${from}&to=${to}`),
  courts: (venueId: string) =>
    apiRequest<{ venue: VenueSettings; courts: Court[] }>(`${v(venueId)}/courts`),
  updateCourt: (
    courtId: string,
    body: {
      name?: string;
      format?: string;
      basePrice?: number;
      active?: boolean;
      applyToFutureSlots?: boolean;
    },
  ) =>
    apiRequest<{ repriced: number }>(
      `/owner/courts/${encodeURIComponent(courtId)}`,
      json('PATCH', body),
    ),
  sports: () => apiRequest<{ id: string; name: string; icon: string }[]>('/owner/sports'),
  priceRules: (venueId: string) => apiRequest<PriceRule[]>(`${v(venueId)}/price-rules`),
  createPriceRule: (venueId: string, body: Omit<PriceRule, 'id' | 'createdAt'>) =>
    apiRequest<{ repriced: number }>(`${v(venueId)}/price-rules`, json('POST', body)),
  deletePriceRule: (venueId: string, id: string) =>
    apiRequest<{ repriced: number }>(`${v(venueId)}/price-rules/${id}`, json('DELETE')),
  createCourt: (
    venueId: string,
    body: { name: string; format: string; basePrice: number; sportId?: string; sportName?: string },
  ) =>
    apiRequest<{ id: string; hours: number; sport: { id: string; name: string } }>(
      `${v(venueId)}/courts`,
      json('POST', body),
    ),
  /** Any set of start hours on `date`, repeated over `days` days. */
  block: (
    courtId: string,
    body: { date: string; hours: number[]; days: number; reason?: string },
    unblock = false,
  ) =>
    apiRequest<{ changed: number; skippedBooked: number }>(
      `/owner/courts/${encodeURIComponent(courtId)}/blocks`,
      json(unblock ? 'DELETE' : 'POST', body),
    ),
  updateVenue: (
    venueId: string,
    body: {
      openingHour?: number;
      closingHour?: number;
      cancellationHours?: number;
      amenities?: string[];
    },
  ) => apiRequest(`${v(venueId)}`, json('PATCH', body)),
  customers: (venueId: string, q?: string) =>
    apiRequest<Customer[]>(`${v(venueId)}/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  reports: (venueId: string, from: string, to: string) =>
    apiRequest<Report>(`${v(venueId)}/reports?from=${from}&to=${to}`),
  offers: (venueId: string) => apiRequest<Offer[]>(`${v(venueId)}/offers`),
  createOffer: (venueId: string, body: Record<string, unknown>) =>
    apiRequest<Offer>(`${v(venueId)}/offers`, json('POST', body)),
  disableOffer: (venueId: string, id: string) =>
    apiRequest(`${v(venueId)}/offers/${id}/disable`, json('POST')),
  staff: (venueId: string) => apiRequest<Staff[]>(`${v(venueId)}/staff`),
  addStaff: (venueId: string, body: { name: string; phone: string; role: 'MANAGER' | 'CASHIER' }) =>
    apiRequest<Staff>(`${v(venueId)}/staff`, json('POST', body)),
  removeStaff: (venueId: string, userId: string) =>
    apiRequest(`${v(venueId)}/staff/${userId}`, json('DELETE')),
};

const tz = 'Asia/Kathmandu';
const npr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
export const money = (paisa: number | null | undefined) =>
  paisa === null || paisa === undefined ? '—' : `NPR ${npr.format(paisa / 100)}`;
export const compact = (n: number) =>
  Math.abs(n) >= 1e5
    ? `${+(n / 1e5).toFixed(1)}L`
    : Math.abs(n) >= 1e3
      ? `${+(n / 1e3).toFixed(1)}K`
      : String(Math.round(n));
const clockFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: tz,
  hour: 'numeric',
  minute: '2-digit',
});
export const clock = (iso: string) => clockFmt.format(new Date(iso));
export const timeRange = (a: string, b: string) => {
  const [x, y] = [clock(a), clock(b)];
  return x.slice(-2) === y.slice(-2) ? `${x.slice(0, -3)} – ${y}` : `${x} – ${y}`;
};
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
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
export const shiftDay = (key: string, days: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(
    new Date(Date.parse(`${key}T12:00:00+05:45`) + days * 86400000),
  );
export const dayTitle = (key: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(`${key}T12:00:00+05:45`));
export const dayShort = (key: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  }).format(new Date(`${key}T12:00:00+05:45`));
export const weekday = (key: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' }).format(
    new Date(`${key}T00:00:00Z`),
  );
export const when = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso));
/** Nepal calendar day of an instant, e.g. "Fri, 30 Oct". */
export const dateOf = (iso: string) =>
  dayShort(new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(iso)));
export const CHANNEL: Record<string, string> = { APP: 'App', WALK_IN: 'Walk-in', PHONE: 'Phone' };
export const METHOD: Record<string, string> = {
  CASH: 'Cash',
  ESEWA_QR: 'eSewa QR',
  CARD: 'Card',
  BANK: 'Bank',
  ESEWA: 'eSewa (app)',
};
