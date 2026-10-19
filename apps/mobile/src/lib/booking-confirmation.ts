import type { Booking, Sport, Venue } from '@kheldim/domain';

export function isConfirmedBooking(b?: Booking): b is Booking {
  if (!b || !['CONFIRMED', 'CHECKED_IN'].includes(b.status)) return false;
  const start = Date.parse(b.startsAt),
    end = Date.parse(b.endsAt);
  if (b.timeSlots) {
    if (
      !b.timeSlots.length ||
      b.timeSlots.some(
        (s) =>
          !Number.isFinite(Date.parse(s.startsAt)) ||
          Date.parse(s.endsAt) <= Date.parse(s.startsAt) ||
          !Number.isSafeInteger(s.price) ||
          s.price <= 0,
      )
    )
      return false;
    const sorted = [...b.timeSlots].sort((a, z) => Date.parse(a.startsAt) - Date.parse(z.startsAt));
    if (
      sorted.some((s, i) => i > 0 && Date.parse(s.startsAt) < Date.parse(sorted[i - 1]!.endsAt)) ||
      Date.parse(sorted[0]!.startsAt) !== start ||
      Date.parse(sorted.at(-1)!.endsAt) !== end ||
      sorted.reduce((sum, s) => sum + s.price, b.equipmentTotal) !== b.total
    )
      return false;
  }
  return (
    !!b.id &&
    !!b.code &&
    !!b.venueName &&
    !!b.courtName &&
    Number.isFinite(start) &&
    end > start &&
    [b.total, b.advance, b.remaining, b.equipmentTotal].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) &&
    b.total > 0 &&
    b.advance > 0 &&
    b.advance + b.remaining === b.total &&
    b.equipmentTotal <= b.total
  );
}
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kathmandu',
  weekday: 'short',
  day: '2-digit',
  month: 'short',
});
const timeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kathmandu',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
const localDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kathmandu',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
export function confirmedDate(iso: string): string {
  const parts = dateFormat.formatToParts(new Date(iso));
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part('weekday')}, ${part('day')} ${part('month')}`;
}
export function confirmedTime(start: string, end: string): string {
  const a = timeFormat.format(new Date(start)).replace(/\s+/g, ' ');
  const b = timeFormat.format(new Date(end)).replace(/\s+/g, ' ');
  const sameDay = localDay.format(new Date(start)) === localDay.format(new Date(end));
  const samePeriod = a.slice(-2) === b.slice(-2);
  return `${sameDay && samePeriod ? a.slice(0, -3) : a}–${b}${sameDay ? '' : ` (${confirmedDate(end)})`}`;
}
export function bookingTimeSummary(b: Pick<Booking, 'startsAt' | 'endsAt' | 'timeSlots'>): string {
  const slots = [
    ...(b.timeSlots?.length ? b.timeSlots : [{ startsAt: b.startsAt, endsAt: b.endsAt }]),
  ].sort((a, z) => Date.parse(a.startsAt) - Date.parse(z.startsAt));
  const groups: { startsAt: string; endsAt: string }[] = [];
  for (const slot of slots) {
    const last = groups.at(-1);
    if (last && Date.parse(last.endsAt) === Date.parse(slot.startsAt)) last.endsAt = slot.endsAt;
    else groups.push({ startsAt: slot.startsAt, endsAt: slot.endsAt });
  }
  return groups.map((s) => confirmedTime(s.startsAt, s.endsAt)).join(', ');
}
export function confirmedDuration(b: Booking): string {
  const minutes = Math.round(
    (b.timeSlots?.length
      ? b.timeSlots.reduce((sum, s) => sum + Date.parse(s.endsAt) - Date.parse(s.startsAt), 0)
      : Date.parse(b.endsAt) - Date.parse(b.startsAt)) / 60000,
  );
  const hours = Math.floor(minutes / 60),
    rest = minutes % 60;
  return [hours ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : '', rest ? `${rest} min` : '']
    .filter(Boolean)
    .join(' ');
}
export function recordedPercent(part: number, total: number): string {
  return `${Number(((part / total) * 100).toFixed(2))}%`;
}
export function venueAddress(venue?: Venue): string {
  if (!venue) return '';
  return venue.location.toLowerCase().includes(venue.city.toLowerCase())
    ? venue.location
    : [venue.location, venue.city].filter(Boolean).join(', ');
}
export function confirmedCourt(b: Booking, venue?: Venue, sports: Sport[] = []) {
  const court = venue?.courts.find((c) => c.name === b.courtName);
  return {
    name: b.courtName,
    sport: sports.find((s) => s.id === court?.sportId)?.name,
    format: court?.format,
  };
}
export function directionsUrl(venue?: Venue): string | null {
  if (!venue) return null;
  const coords =
    Number.isFinite(venue.latitude) &&
    Math.abs(venue.latitude) <= 90 &&
    Number.isFinite(venue.longitude) &&
    Math.abs(venue.longitude) <= 180;
  const destination = coords ? `${venue.latitude},${venue.longitude}` : venueAddress(venue);
  return destination
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`
    : null;
}
// Deliberately exclude booking codes, QR payloads, payment IDs and customer information.
export function publicBookingSummary(b: Booking, venue?: Venue, demo = false): string {
  return [
    demo ? 'Keldim · Demo booking (not valid for entry)' : 'Keldim · Game on!',
    b.venueName,
    b.courtName,
    `${confirmedDate(b.startsAt)} · ${bookingTimeSummary(b)} · ${confirmedDuration(b)}`,
    venueAddress(venue),
  ]
    .filter(Boolean)
    .join('\n');
}
export function neutralBookingMessage(b?: Booking): { title: string; message: string } {
  switch (b?.status) {
    case 'PAYMENT_PENDING':
      return {
        title: 'Payment is pending',
        message:
          'Your booking is not confirmed yet. Check My Bookings for the latest payment status.',
      };
    case 'EXPIRED':
      return {
        title: 'This reservation has expired',
        message:
          'This booking is not confirmed. Open My Bookings to review it or choose another time.',
      };
    case 'CANCELLED':
      return {
        title: 'Booking cancelled',
        message: 'This booking is no longer active. You can review it in My Bookings.',
      };
    case 'REFUND_PENDING':
      return {
        title: 'Payment needs review',
        message: 'This booking is not confirmed. Check My Bookings for the refund review status.',
      };
    case 'REFUNDED':
      return {
        title: 'Booking refunded',
        message: 'This booking is no longer active. Your record is available in My Bookings.',
      };
    case 'COMPLETED':
      return {
        title: 'This booking is completed',
        message: 'You can review your past booking in My Bookings.',
      };
    default:
      return {
        title: 'Booking details unavailable',
        message:
          'We cannot show a confirmed pass without a complete booking record. Please check My Bookings.',
      };
  }
}
const escapeXml = (text: string) =>
  text.replace(
    /[<>&"']/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!,
  );
export function passFileName(b: Booking, demo: boolean): string {
  return `${demo ? 'DEMO-' : ''}Keldim-pass-${b.code.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60)}.svg`;
}
// Self-contained pass export. QR PNG, when provided, comes from the existing rendered pass.
export function passSvg(b: Booking, address: string, demo: boolean, qrPng?: string): string {
  if (!isConfirmedBooking(b)) throw new Error('A confirmed booking is required to export a pass.');
  if (qrPng && !/^[A-Za-z0-9+/=\r\n]+$/.test(qrPng)) throw new Error('Invalid pass image.');
  const lines = [
    b.venueName,
    address,
    b.courtName,
    confirmedDate(b.startsAt),
    bookingTimeSummary(b),
    confirmedDuration(b),
    `Booking reference: ${b.code}`,
  ];
  const wrapped = lines.flatMap((line, i) => {
    const chars = [...line];
    const rows = [];
    for (let start = 0; start < chars.length; start += 48)
      rows.push({ value: chars.slice(start, start + 48).join(''), title: i === 0 });
    return rows;
  });
  const text = wrapped
    .map(
      (line, i) =>
        `<text x="28" y="${105 + i * 28}" font-size="${line.title ? 18 : 15}" fill="#0F172A">${escapeXml(line.value)}</text>`,
    )
    .join('');
  const qrY = 105 + wrapped.length * 28;
  const height = qrY + 192;
  const qr =
    !demo && b.qrToken && qrPng
      ? `<image x="28" y="${qrY}" width="132" height="132" href="data:image/png;base64,${qrPng}"/>`
      : `<rect x="28" y="${qrY}" width="132" height="132" rx="10" fill="#F1F5F9"/><text x="40" y="${qrY + 65}" font-size="13">${demo ? 'DEMO · NO ENTRY' : 'QR unavailable'}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="${height}" viewBox="0 0 540 ${height}"><rect width="540" height="${height}" rx="20" fill="white"/><rect width="540" height="64" rx="20" fill="#C0F01E"/><text x="28" y="42" font-family="sans-serif" font-size="24" font-weight="700">${demo ? 'DEMO BOOKING PASS' : 'Keldim · Booking pass'}</text><g font-family="sans-serif">${text}${qr}<text x="28" y="${height - 28}" font-size="13" fill="#475569">${demo ? 'Demo only. Not valid for entry. No payment was made.' : 'Private entry pass. Show this at the venue.'}</text></g></svg>`;
}
