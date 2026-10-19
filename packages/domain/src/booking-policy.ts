import type { BookingStatus } from './index';
export function canCheckIn(
  status: BookingStatus,
  startsAt: Date,
  endsAt: Date,
  now: Date,
): boolean {
  return (
    status === 'CONFIRMED' && now.getTime() >= startsAt.getTime() - 30 * 60000 && now <= endsAt
  );
}
export function paymentOutcome(
  status: BookingStatus,
  expiresAt: Date,
  hasSlot: boolean,
  now: Date,
): 'CONFIRMED' | 'REFUND_PENDING' {
  return status === 'PAYMENT_PENDING' && hasSlot && expiresAt > now
    ? 'CONFIRMED'
    : 'REFUND_PENDING';
}
