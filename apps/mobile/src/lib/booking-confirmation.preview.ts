/** Isolated presentation fixtures. Never saved as bookings or used by the production booking route. */
import type { Booking } from '@kheldim/domain';
import { venues, sports } from '@kheldim/domain/fixtures';
const venue = venues.find((v) => v.id === 'kathmandu-arena')!;
const base: Booking = {
  id: 'confirmation-preview-multi',
  code: 'DEMO-KHEL-89421',
  venueId: venue.id,
  venueName: venue.name,
  venueImage: venue.image,
  courtName: 'Court 2',
  startsAt: '2026-10-26T19:00:00+05:45',
  endsAt: '2026-10-26T21:00:00+05:45',
  status: 'CONFIRMED',
  total: 400000,
  advance: 32000,
  remaining: 368000,
  equipmentTotal: 20000,
  expiresAt: '2026-10-26T18:00:00+05:45',
  createdAt: '2026-10-20T09:00:00+05:45',
};
export function confirmationPreview(scenario: string) {
  let booking: Booking | undefined = { ...base, id: `confirmation-preview-${scenario}` };
  if (scenario === 'single')
    booking = {
      ...booking,
      endsAt: '2026-10-26T20:00:00+05:45',
      total: 200000,
      advance: 16000,
      remaining: 184000,
      equipmentTotal: 0,
    };
  if (scenario === 'pending') booking.status = 'PAYMENT_PENDING';
  if (scenario === 'failed') booking.status = 'REFUND_PENDING';
  if (scenario === 'legacy') booking = { ...booking, advance: 40000, remaining: 360000 };
  if (scenario === 'invalid') booking = { ...booking, remaining: 1 };
  if (scenario === 'long')
    booking = {
      ...booking,
      venueName:
        'Kathmandu Arena & Futsal Hub — The Riverside Indoor Sports and Community Recreation Centre',
      courtName: 'Championship Court — North Wing',
      code: 'DEMO-KHELDIM-KATHMANDU-VERY-LONG-REFERENCE-89421',
    };
  if (scenario === 'missing') booking = undefined;
  return { booking, venue, sports };
}
