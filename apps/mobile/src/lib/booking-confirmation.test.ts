import { describe, expect, it } from 'vitest';
import { venues, sports } from '@kheldim/domain/fixtures';
import { confirmationPreview } from './booking-confirmation.preview';
import {
  confirmedCourt,
  bookingTimeSummary,
  confirmedDate,
  confirmedDuration,
  confirmedTime,
  directionsUrl,
  isConfirmedBooking,
  neutralBookingMessage,
  passFileName,
  passSvg,
  publicBookingSummary,
  recordedPercent,
  venueAddress,
} from './booking-confirmation';
const b = confirmationPreview('multi').booking!;
const venue = venues.find((v) => v.id === b.venueId)!;
describe('recorded booking confirmation presentation', () => {
  it('sums recorded duration and never presents unselected gaps as booked time', () => {
    const record = {
      ...b,
      startsAt: '2026-10-26T06:00:00+05:45',
      endsAt: '2026-10-26T10:00:00+05:45',
      total: 400000,
      equipmentTotal: 0,
      timeSlots: [
        {
          startsAt: '2026-10-26T06:00:00+05:45',
          endsAt: '2026-10-26T07:00:00+05:45',
          price: 120000,
        },
        {
          startsAt: '2026-10-26T08:00:00+05:45',
          endsAt: '2026-10-26T09:00:00+05:45',
          price: 130000,
        },
        {
          startsAt: '2026-10-26T09:00:00+05:45',
          endsAt: '2026-10-26T10:00:00+05:45',
          price: 150000,
        },
      ],
    };
    expect(isConfirmedBooking(record)).toBe(true);
    expect(confirmedDuration(record)).toBe('3 hours');
    expect(bookingTimeSummary(record)).toBe('6:00–7:00 AM, 8:00–10:00 AM');
    expect(
      isConfirmedBooking({
        ...record,
        timeSlots: record.timeSlots.map((s) => ({ ...s, price: 1 })),
      }),
    ).toBe(false);
  });
  it('shows success only for complete confirmed or checked-in records', () => {
    expect(isConfirmedBooking(b)).toBe(true);
    expect(isConfirmedBooking({ ...b, status: 'CHECKED_IN' })).toBe(true);
    for (const status of [
      'PAYMENT_PENDING',
      'EXPIRED',
      'CANCELLED',
      'REFUND_PENDING',
      'REFUNDED',
      'COMPLETED',
    ] as const)
      expect(isConfirmedBooking({ ...b, status })).toBe(false);
    expect(isConfirmedBooking(undefined)).toBe(false);
    expect(isConfirmedBooking({ ...b, advance: 0, remaining: b.total })).toBe(false);
    expect(isConfirmedBooking({ ...b, remaining: 1 })).toBe(false);
    expect(isConfirmedBooking({ ...b, startsAt: 'invalid' })).toBe(false);
    expect(isConfirmedBooking({ ...b, endsAt: b.startsAt })).toBe(false);
  });
  it('formats a single hour and the full multiple-hour range in Nepal time', () => {
    expect(confirmedTime(b.startsAt, b.endsAt)).toBe('7:00–9:00 PM');
    expect(confirmedDate(b.startsAt)).toBe('Mon, 26 Oct');
    expect(confirmedDuration(b)).toBe('2 hours');
    const single = confirmationPreview('single').booking!;
    expect(confirmedDuration(single)).toBe('1 hour');
    expect(confirmedTime(single.startsAt, single.endsAt)).toBe('7:00–8:00 PM');
  });
  it('keeps AM/PM boundaries and dates unambiguous across midnight', () => {
    expect(confirmedTime('2026-10-26T11:00:00+05:45', '2026-10-26T13:00:00+05:45')).toBe(
      '11:00 AM–1:00 PM',
    );
    expect(confirmedTime('2026-10-26T23:00:00+05:45', '2026-10-27T01:00:00+05:45')).toBe(
      '11:00 PM–1:00 AM (Tue, 27 Oct)',
    );
    expect(confirmedDuration({ ...b, endsAt: '2026-10-26T20:30:00+05:45' })).toBe('1 hour 30 min');
  });
  it('preserves recorded totals including gear, and labels legacy payment ratios honestly', () => {
    expect([b.total, b.advance, b.remaining, b.equipmentTotal]).toEqual([
      400000, 32000, 368000, 20000,
    ]);
    expect(recordedPercent(b.advance, b.total)).toBe('8%');
    expect(recordedPercent(b.remaining, b.total)).toBe('92%');
    const legacy = confirmationPreview('legacy').booking!;
    expect(recordedPercent(legacy.advance, legacy.total)).toBe('10%');
    expect(legacy.advance).toBe(40000);
    expect(legacy.remaining).toBe(360000);
    expect(recordedPercent(b.total, b.total)).toBe('100%');
  });
  it('resolves sport, court type and address from the existing catalog without inventing missing data', () => {
    expect(confirmedCourt(b, venue, sports)).toEqual({
      name: 'Court 2',
      sport: 'Futsal',
      format: '5-a-side · FIFA turf',
    });
    expect(venueAddress(venue)).toBe('New Baneshwor, Kathmandu');
    expect(confirmedCourt(b)).toEqual({ name: 'Court 2', sport: undefined, format: undefined });
    expect(venueAddress()).toBe('');
  });
  it('builds directions from verified catalog coordinates or address', () => {
    expect(directionsUrl(venue)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=27.6915%2C85.342',
    );
    expect(directionsUrl({ ...venue, latitude: NaN })).toContain(
      encodeURIComponent('New Baneshwor, Kathmandu'),
    );
    expect(directionsUrl()).toBeNull();
    expect(venueAddress({ ...venue, location: 'Baluwatar, Kathmandu' })).toBe(
      'Baluwatar, Kathmandu',
    );
  });
  it('never shares private entry credentials, customer data or payment amounts', () => {
    const share = publicBookingSummary(
      {
        ...b,
        qrToken: 'PRIVATE-ENTRY-SECRET',
        customerName: 'Private Player',
        customerPhone: '9800000000',
      },
      venue,
    );
    expect(share).toContain(b.venueName);
    expect(share).toContain('7:00–9:00 PM · 2 hours');
    for (const privateValue of [
      b.code,
      b.id,
      'PRIVATE-ENTRY-SECRET',
      'Private Player',
      '9800000000',
      'NPR',
    ])
      expect(share).not.toContain(privateValue);
    expect(publicBookingSummary(b, venue, true)).toContain('Demo booking (not valid for entry)');
  });
  it('marks demo exports, includes recorded times, and never creates an entry QR', () => {
    const svg = passSvg(b, venueAddress(venue), true);
    expect(svg).toContain('DEMO BOOKING PASS');
    expect(svg).toContain('Not valid for entry');
    expect(svg).toContain('7:00–9:00 PM');
    expect(svg).not.toContain('<image');
    expect(passFileName(b, true)).toMatch(/^DEMO-.*\.svg$/);
    expect(passSvg(b, '', false)).toContain('QR unavailable');
  });
  it('exports only an existing QR image and escapes untrusted text', () => {
    const record = { ...b, venueName: '<script>alert("x")</script>', qrToken: 'EXISTING-SECRET' };
    const svg = passSvg(record, 'Address & Place', false, 'YWJjZA==');
    expect(svg).toContain('data:image/png;base64,YWJjZA==');
    expect(svg).not.toContain('EXISTING-SECRET');
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).toContain('Address &amp; Place');
    expect(() => passSvg(record, '', false, '<script>')).toThrow();
    expect(() => passSvg({ ...b, status: 'PAYMENT_PENDING' }, '', true)).toThrow();
    expect(passFileName({ ...b, code: '../../<script>' }, false)).not.toContain('/');
  });
  it('uses neutral messages for pending, failed/refund and missing data', () => {
    expect(neutralBookingMessage({ ...b, status: 'PAYMENT_PENDING' }).title).toBe(
      'Payment is pending',
    );
    expect(neutralBookingMessage({ ...b, status: 'REFUND_PENDING' }).title).toBe(
      'Payment needs review',
    );
    expect(neutralBookingMessage().title).toBe('Booking details unavailable');
  });
});
