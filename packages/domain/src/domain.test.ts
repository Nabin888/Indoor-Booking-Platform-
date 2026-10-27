import { describe, expect, it } from 'vitest';
import {
  basisPoints,
  quote,
  money,
  nepalDate,
  createBookingSchema,
  phoneSchema,
  normalizeNepalPhone,
  canCheckIn,
  paymentOutcome,
} from './index';
describe('integer financial rules', () => {
  it('deducts 8% from court revenue without a player surcharge', () => {
    expect(quote(200000, 35000)).toEqual({
      total: 235000,
      commission: 16000,
      venueSettlement: 219000,
      advance: 18800,
      remaining: 216200,
    });
  });
  it('rounds to the nearest paisa with integer arithmetic', () => {
    expect(basisPoints(101, 5000)).toBe(51);
    expect(quote(101, 0).advance).toBe(8);
  });
  it('supports an independently configured advance and commission', () => {
    expect(quote(200000, 0, 800, 2500)).toMatchObject({
      advance: 50000,
      commission: 16000,
      total: 200000,
    });
  });
  it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1])('rejects invalid money %s', (amount) => {
    expect(() => quote(amount, 0)).toThrow();
  });
  it('rejects unsafe totals and invalid percentages', () => {
    expect(() => quote(Number.MAX_SAFE_INTEGER, 1)).toThrow();
    expect(() => basisPoints(1000, 10001)).toThrow();
  });
  it('displays fractional rupees only when needed', () => {
    expect(money(200000)).toBe('NPR 2,000');
    expect(money(12550)).toBe('NPR 125.5');
  });
});
describe('booking boundaries', () => {
  const start = new Date('2026-10-20T19:00:00+05:45');
  const end = new Date('2026-10-20T20:00:00+05:45');
  it('permits one confirmed pass in the arrival window', () => {
    expect(canCheckIn('CONFIRMED', start, end, new Date('2026-10-20T18:30:00+05:45'))).toBe(true);
    expect(canCheckIn('CHECKED_IN', start, end, start)).toBe(false);
    expect(canCheckIn('CANCELLED', start, end, start)).toBe(false);
  });
  it('rejects early and late check-in', () => {
    expect(canCheckIn('CONFIRMED', start, end, new Date(start.getTime() - 1800001))).toBe(false);
    expect(canCheckIn('CONFIRMED', start, end, new Date(end.getTime() + 1))).toBe(false);
  });
  it('routes late or cancelled captured payments to refund review', () => {
    expect(paymentOutcome('PAYMENT_PENDING', end, true, start)).toBe('CONFIRMED');
    expect(paymentOutcome('PAYMENT_PENDING', start, true, start)).toBe('REFUND_PENDING');
    expect(paymentOutcome('EXPIRED', end, false, start)).toBe('REFUND_PENDING');
    expect(paymentOutcome('CANCELLED', end, false, start)).toBe('REFUND_PENDING');
  });
  it('uses Nepal date boundaries independently of host timezone', () => {
    expect(nepalDate(new Date('2026-10-15T18:30:00Z'))).toBe('2026-10-16');
  });
  it('rejects malformed phones and duplicate equipment', () => {
    expect(phoneSchema.safeParse('+9779801234567').success).toBe(true);
    expect(phoneSchema.parse('9801234567')).toBe('+9779801234567');
    expect(
      createBookingSchema.safeParse({
        slotId: '61742712-4430-4ace-a763-224e1e952bb2',
        equipment: [
          { equipmentId: 'boots', quantity: 1 },
          { equipmentId: 'boots', quantity: 2 },
        ],
      }).success,
    ).toBe(false);
  });
});
describe('Nepal mobile normalization', () => {
  it.each(['9801234567', '+9779801234567', ' 9801234567 '])('normalizes %s', (phone) => {
    expect(normalizeNepalPhone(phone)).toBe('+9779801234567');
  });
  it('accepts 97 numbers and rejects unsupported prefixes, lengths, and separators', () => {
    expect(phoneSchema.parse('9701234567')).toBe('+9779701234567');
    for (const value of [
      '9601234567',
      '980123456',
      '98012345678',
      '+919801234567',
      '98-01234567',
      '9779801234567',
      '',
    ]) {
      expect(phoneSchema.safeParse(value).success).toBe(false);
    }
  });
});
