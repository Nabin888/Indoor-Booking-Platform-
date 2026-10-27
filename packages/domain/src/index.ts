import { z } from 'zod';
export { canCheckIn, paymentOutcome } from './booking-policy';
export type Sport = { id: string; name: string; icon: string };
export type Court = { id: string; name: string; sportId: string; format: string };
export type Equipment = {
  id: string;
  name: string;
  detail: string;
  price: number;
  sizes: string[];
  stock: number;
};
export type Venue = {
  id: string;
  name: string;
  location: string;
  city: string;
  latitude: number;
  longitude: number;
  distance: number;
  rating: number;
  reviewCount: number;
  image: string;
  amenities: string[];
  courts: Court[];
  equipment: Equipment[];
  startingPrice: number;
  featured: boolean;
  cancellationHours: number;
};
export type Slot = {
  id: string;
  courtId: string;
  startsAt: string;
  endsAt: string;
  price: number;
  available: boolean;
};
export type BookingStatus =
  | 'PAYMENT_PENDING'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'REFUND_PENDING'
  | 'REFUNDED';
export type Booking = {
  customerName?: string;
  customerPhone?: string;
  source?: 'APP' | 'WALK_IN';
  id: string;
  code: string;
  venueId: string;
  venueName: string;
  venueImage: string;
  courtName: string;
  startsAt: string;
  endsAt: string;
  status: BookingStatus;
  total: number;
  advance: number;
  remaining: number;
  equipmentTotal: number;
  timeSlots?: { startsAt: string; endsAt: string; price: number }[];
  expiresAt: string;
  qrToken?: string;
  createdAt: string;
};
export type User = {
  id: string;
  name: string;
  phone: string;
  role: 'PLAYER' | 'VENUE_OWNER' | 'PLATFORM_ADMIN';
  points: number;
};
export type Session = { accessToken: string; refreshToken: string; user: User };
export type Match = {
  id: string;
  title: string;
  sportId: string;
  venue: string;
  startsAt: string;
  fee: number;
  capacity: number;
  joined: number;
  host: string;
  skill: string;
  description: string;
  requested?: boolean;
};
export type Team = { id: string; name: string; members: number; wins: number; matches: number };
export type Product = {
  id: string;
  name: string;
  category: string;
  price: number;
  icon: string;
  sizes: string[];
};
export type PaymentIntent = { bookingId: string; checkoutUrl: string };
export type ApiEnvelope<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string; retryAfterSeconds?: number } };
/** Store Nepal mobile numbers in E.164; accept the provider's local 97/98 formats. */
export function normalizeNepalPhone(value: string): string {
  const phone = value.trim();
  const local = phone.startsWith('+977') ? phone.slice(4) : phone;
  if (!/^9[78]\d{8}$/.test(local)) throw new Error('Enter a valid Nepal mobile number');
  return `+977${local}`;
}
export const phoneSchema = z.string().transform((value, ctx) => {
  try {
    return normalizeNepalPhone(value);
  } catch {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid Nepal mobile number' });
    return z.NEVER;
  }
});
export const otpRequestSchema = z.object({ phone: phoneSchema });
export const otpVerifySchema = z.object({
  phone: phoneSchema,
  code: z.string().regex(/^\d{6}$/),
  name: z.string().trim().min(2).max(80).optional(),
});
export const equipmentSelectionSchema = z
  .object({
    equipmentId: z.string().min(1),
    quantity: z.number().int().min(1).max(10),
    size: z.string().max(20).optional(),
  })
  .strict();
export const createBookingSchema = z
  .object({
    slotId: z.string().uuid(),
    slotIds: z.array(z.string().uuid()).min(1).max(15).optional(),
    equipment: z.array(equipmentSelectionSchema).max(12).default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.slotIds &&
      (!value.slotIds.includes(value.slotId) ||
        new Set(value.slotIds).size !== value.slotIds.length)
    )
      ctx.addIssue({ code: 'custom', message: 'Select unique slots including the first slot' });
    if (new Set(value.equipment.map((e) => e.equipmentId)).size !== value.equipment.length)
      ctx.addIssue({ code: 'custom', message: 'Duplicate equipment selection' });
  });
export type CreateBooking = z.infer<typeof createBookingSchema>;
export const money = (paisa: number) =>
  `NPR ${new Intl.NumberFormat('en-NP', { maximumFractionDigits: paisa % 100 ? 2 : 0 }).format(paisa / 100)}`;
export function basisPoints(amount: number, bps: number): number {
  if (
    !Number.isSafeInteger(amount) ||
    amount < 0 ||
    !Number.isInteger(bps) ||
    bps < 0 ||
    bps > 10000
  )
    throw new Error('Invalid money or rate');
  return Number((BigInt(amount) * BigInt(bps) + 5000n) / 10000n);
}
export function quote(court: number, equipment: number, commissionBps = 800, advanceBps = 800) {
  if (![court, equipment].every((v) => Number.isSafeInteger(v) && v >= 0))
    throw new Error('Invalid amount');
  const total = court + equipment;
  if (!Number.isSafeInteger(total)) throw new Error('Amount exceeds supported range');
  const commission = basisPoints(court, commissionBps);
  const advance = basisPoints(total, advanceBps);
  return {
    total,
    commission,
    venueSettlement: total - commission,
    advance,
    remaining: total - advance,
  };
}
export function nepalDate(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}
export function dateAfter(days: number): string {
  return nepalDate(new Date(Date.now() + days * 86400000));
}
export const dateLabel = (date: string) =>
  new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Kathmandu',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(date.length === 10 ? `${date}T12:00:00+05:45` : date));
export const timeLabel = (iso: string) =>
  new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Kathmandu',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso));
