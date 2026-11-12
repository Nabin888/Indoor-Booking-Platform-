import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { z } from 'zod';
import {
  canCheckIn,
  couponCodeSchema,
  createBookingSchema,
  equipmentSelectionSchema,
  nepalDate,
  phoneSchema,
} from '@kheldim/domain';
import { Database, ok } from './core';
import type { AuthRequest } from './auth';
import { BookingService, fingerprint, qrToken } from './bookings';
import { enqueuePush } from './push-events';
import { audit } from './admin/audit';
import { csv, dateRange } from './admin/operations';
import { SlotPlanner } from './admin/venues';
import { AvailabilityFeed } from './realtime';
import { reprice, slotPrice, venueRules } from './pricing';

/** Who may do what at a venue's counter. The owner can do everything. */
export type VenueRole = 'OWNER' | 'MANAGER' | 'CASHIER';
const LEVEL: Record<VenueRole, number> = { CASHIER: 1, MANAGER: 2, OWNER: 3 };
const PAID = ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'] as const;
const METHODS = ['CASH', 'ESEWA_QR', 'CARD', 'BANK'] as const;
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional();
const DAY_MS = 86400000;
const bounds = (date: string) => {
  const start = new Date(`${date}T00:00:00+05:45`);
  return { start, end: new Date(start.getTime() + DAY_MS) };
};
const addDays = (date: string, days: number) =>
  nepalDate(new Date(Date.parse(`${date}T12:00:00+05:45`) + days * DAY_MS));
/** Hourly slots run 6–7 AM through 8–9 PM unless the venue sets its own hours. */
const DEFAULT_OPEN = 6;
const DEFAULT_CLOSE = 21;
const sportIcon = (name: string) => {
  const n = name.toLowerCase();
  if (/swim|pool|aqua/.test(n)) return 'water-outline';
  if (/cricket|cricsal/.test(n)) return 'baseball-outline';
  if (/foot|futsal|soccer/.test(n)) return 'football-outline';
  if (/basket/.test(n)) return 'basketball-outline';
  if (/tennis|badminton|squash|padel|pickle/.test(n)) return 'tennisball-outline';
  return 'trophy-outline';
};
const hourOf = (d: Date) =>
  Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kathmandu',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(d),
  );
/** Reservations that still matter: paid ones, plus unpaid holds that have not expired. */
const live = (now: Date): Prisma.BookingWhereInput => ({
  OR: [{ status: { in: [...PAID] } }, { status: 'PAYMENT_PENDING', expiresAt: { gt: now } }],
});
const rowInclude = {
  user: { select: { id: true, name: true, phone: true } },
  payment: { select: { provider: true, status: true, amount: true } },
  venuePayments: { select: { amount: true } },
  slot: { select: { courtId: true } },
} satisfies Prisma.BookingInclude;
type Row = Prisma.BookingGetPayload<{ include: typeof rowInclude }>;

/** Money received so far: verified online advance (or legacy cash) plus counter collections. */
export function paidOf(b: Pick<Row, 'payment' | 'venuePayments'>) {
  return (
    (b.payment?.status === 'VERIFIED' ? b.payment.amount : 0) +
    b.venuePayments.reduce((sum, p) => sum + p.amount, 0)
  );
}
export function playState(b: Pick<Row, 'status' | 'startsAt' | 'endsAt'>, now: Date) {
  if (b.status === 'PAYMENT_PENDING') return 'AWAITING_PAYMENT';
  if (!PAID.includes(b.status as (typeof PAID)[number])) return b.status;
  if (b.endsAt <= now) return 'COMPLETED';
  if (b.status === 'CHECKED_IN') return 'CHECKED_IN';
  if (b.startsAt <= now) return 'IN_PLAY';
  return 'UPCOMING';
}
export function bookingRow(b: Row, now: Date) {
  const paid = paidOf(b);
  const outstanding = PAID.includes(b.status as (typeof PAID)[number])
    ? Math.max(0, b.total - paid)
    : 0;
  return {
    id: b.id,
    code: b.code,
    customerName: b.user.name,
    customerPhone: b.user.phone,
    courtId: b.slot?.courtId ?? null,
    courtName: b.courtName,
    startsAt: b.startsAt.toISOString(),
    endsAt: b.endsAt.toISOString(),
    channel: b.channel,
    status: b.status,
    state: playState(b, now),
    total: b.total,
    paid,
    outstanding,
    paymentState:
      b.status === 'PAYMENT_PENDING'
        ? 'AWAITING'
        : paid >= b.total
          ? 'PAID'
          : paid > 0
            ? 'PARTIAL'
            : 'UNPAID',
  };
}

@Injectable()
export class OwnerPosService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(BookingService) private bookings: BookingService,
    @Inject(SlotPlanner) private planner: SlotPlanner,
    @Optional() @Inject(AvailabilityFeed) private feed?: AvailabilityFeed,
  ) {}

  /** Every venue endpoint goes through here: ownership or staff role, checked per request. */
  async access(userId: string, venueId: string, min: VenueRole) {
    const venue = await this.db.venue.findUnique({
      where: { id: venueId },
      include: { staff: { where: { userId } } },
    });
    if (!venue) throw new NotFoundException('Venue not found');
    const role: VenueRole | undefined =
      venue.ownerId === userId ? 'OWNER' : (venue.staff[0]?.role as VenueRole | undefined);
    if (!role || (role !== 'OWNER' && venue.status !== 'APPROVED'))
      throw new ForbiddenException('You do not have access to this venue.');
    if (LEVEL[role] < LEVEL[min])
      throw new ForbiddenException('Your role at this venue cannot do this.');
    return { venue, role };
  }
  private async bookingAccess(userId: string, bookingId: string, min: VenueRole) {
    const booking = await this.db.booking.findUnique({ where: { id: bookingId } });
    if (!booking) throw new NotFoundException('Booking not found');
    await this.access(userId, booking.venueId, min);
    return booking;
  }

  me(userId: string) {
    return this.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, name: true, phone: true },
    });
  }
  async workspaces(userId: string) {
    const [owned, staffed] = await Promise.all([
      this.db.venue.findMany({
        where: { ownerId: userId },
        select: { id: true, name: true, city: true, location: true, image: true, status: true },
        orderBy: { name: 'asc' },
      }),
      this.db.venueStaff.findMany({
        where: { userId, venue: { status: 'APPROVED' } },
        include: {
          venue: {
            select: { id: true, name: true, city: true, location: true, image: true, status: true },
          },
        },
      }),
    ]);
    return [
      ...owned.map((v) => ({ ...v, role: 'OWNER' as VenueRole })),
      ...staffed.map((s) => ({ ...s.venue, role: s.role as VenueRole })),
    ];
  }

  async dashboard(venueId: string, date: string) {
    const now = new Date();
    const { start, end } = bounds(date);
    const isToday = date === nepalDate(now);
    const [courts, rows, slots, collectedVenue, collectedOnline, upcomingBlocks] =
      await Promise.all([
        this.db.court.findMany({
          where: { venueId, active: true },
          include: { sport: true },
          orderBy: { name: 'asc' },
        }),
        this.db.booking.findMany({
          where: { venueId, startsAt: { gte: start, lt: end }, ...live(now) },
          include: rowInclude,
          orderBy: { startsAt: 'asc' },
        }),
        this.db.slot.findMany({
          where: { court: { venueId, active: true }, startsAt: { gte: start, lt: end } },
          select: {
            courtId: true,
            startsAt: true,
            blocked: true,
            booking: { select: { id: true } },
            reservation: { select: { id: true } },
          },
        }),
        this.db.venuePayment.aggregate({
          where: { venueId, createdAt: { gte: start, lt: end } },
          _sum: { amount: true },
        }),
        this.db.payment.aggregate({
          where: { status: 'VERIFIED', verifiedAt: { gte: start, lt: end }, booking: { venueId } },
          _sum: { amount: true },
        }),
        this.db.slot.findMany({
          where: {
            court: { venueId },
            blocked: true,
            blockReason: { not: null },
            startsAt: { gte: now, lt: new Date(now.getTime() + 2 * DAY_MS) },
          },
          include: { court: { select: { name: true } } },
          orderBy: { startsAt: 'asc' },
        }),
      ]);
    const today = rows.map((r) => bookingRow(r, now));
    const sellable = slots.filter((s) => !s.blocked);
    const taken = slots.filter((s) => s.booking || s.reservation).length;
    const inPlay = today.filter((r) => r.state === 'IN_PLAY' || r.state === 'CHECKED_IN');
    const confirmed = today.filter((r) => PAID.includes(r.status as (typeof PAID)[number]));

    // Mon–Sun of the selected date's week (Nepal calendar).
    const offset = (new Date(`${date}T12:00:00+05:45`).getUTCDay() + 6) % 7;
    const monday = addDays(date, -offset);
    const weekRows = await this.db.booking.findMany({
      where: {
        venueId,
        status: { in: [...PAID] },
        startsAt: {
          gte: bounds(monday).start,
          lt: new Date(bounds(monday).start.getTime() + 7 * DAY_MS),
        },
      },
      select: { startsAt: true, total: true },
    });
    const week = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(monday, i);
      const dayRows = weekRows.filter((b) => nepalDate(b.startsAt) === d);
      return {
        date: d,
        bookings: dayRows.length,
        revenue: dayRows.reduce((s, b) => s + b.total, 0),
      };
    });

    const courtStatus = courts.map((court) => {
      const mine = today.filter(
        (r) => r.courtId === court.id || (!r.courtId && r.courtName === court.name),
      );
      const current = isToday
        ? mine.find((r) => r.state === 'IN_PLAY' || r.state === 'CHECKED_IN')
        : undefined;
      const next = mine.find((r) => r.state === 'UPCOMING' || r.state === 'AWAITING_PAYMENT');
      return {
        courtId: court.id,
        name: court.name,
        format: court.format,
        sport: court.sport.name,
        status: current ? 'IN_PLAY' : next ? 'NEXT' : 'AVAILABLE',
        current: current ?? null,
        next: next ?? null,
      };
    });

    // Maintenance: contiguous blocked hours per court, next 48 hours.
    const maintenance: { court: string; reason: string; startsAt: string; endsAt: string }[] = [];
    for (const s of upcomingBlocks) {
      const last = maintenance.at(-1);
      const endsAt = new Date(s.startsAt.getTime() + 3600000).toISOString();
      if (
        last &&
        last.court === s.court.name &&
        last.reason === s.blockReason &&
        last.endsAt === s.startsAt.toISOString()
      )
        last.endsAt = endsAt;
      else
        maintenance.push({
          court: s.court.name,
          reason: s.blockReason ?? 'Blocked',
          startsAt: s.startsAt.toISOString(),
          endsAt,
        });
    }
    const balances = confirmed.filter((r) => r.outstanding > 0);
    const awaiting = today.filter((r) => r.state === 'AWAITING_PAYMENT');
    return {
      date,
      isToday,
      kpis: {
        todaysBookings: today.length,
        completed: today.filter((r) => r.state === 'COMPLETED').length,
        remaining: today.filter((r) => r.state !== 'COMPLETED').length,
        availableCourtHours: slots.filter(
          (s) => !s.blocked && !s.booking && !s.reservation && s.startsAt > now,
        ).length,
        // Money received today: counter collections plus verified online advances.
        collectedToday: (collectedVenue._sum.amount ?? 0) + (collectedOnline._sum.amount ?? 0),
        outstanding: balances.reduce((s, r) => s + r.outstanding, 0),
        occupancy: sellable.length ? taken / sellable.length : null,
        liveCourts: inPlay.length ? new Set(inPlay.map((r) => r.courtId ?? r.courtName)).size : 0,
        totalCourts: courts.length,
      },
      week,
      sources: (['APP', 'WALK_IN', 'PHONE'] as const).map((channel) => ({
        channel,
        count: today.filter((r) => r.channel === channel).length,
      })),
      courts: courtStatus,
      bookings: today,
      attention: {
        balances: {
          count: balances.length,
          total: balances.reduce((s, r) => s + r.outstanding, 0),
        },
        awaiting: { count: awaiting.length, first: awaiting[0] ?? null },
        maintenance,
      },
    };
  }

  async calendar(venueId: string, date: string) {
    const now = new Date();
    const { start, end } = bounds(date);
    const courts = await this.db.court.findMany({
      where: { venueId, active: true },
      include: {
        sport: { select: { id: true, name: true } },
        slots: {
          where: { startsAt: { gte: start, lt: end } },
          orderBy: { startsAt: 'asc' },
          include: {
            booking: { include: rowInclude },
            reservation: { include: { booking: { include: rowInclude } } },
          },
        },
      },
      orderBy: { name: 'asc' },
    });
    return courts.map((court) => ({
      id: court.id,
      name: court.name,
      format: court.format,
      sport: court.sport.name,
      sportId: court.sport.id,
      basePrice: court.basePrice,
      slots: court.slots.map((s) => {
        const booking = s.reservation?.booking ?? s.booking;
        const liveBooking =
          booking &&
          !['EXPIRED', 'CANCELLED', 'REFUND_PENDING', 'REFUNDED'].includes(booking.status)
            ? booking
            : null;
        return {
          id: s.id,
          hour: hourOf(s.startsAt),
          startsAt: s.startsAt.toISOString(),
          endsAt: s.endsAt.toISOString(),
          price: s.price,
          state: liveBooking
            ? 'BOOKED'
            : s.blocked
              ? 'BLOCKED'
              : s.startsAt <= now
                ? 'PAST'
                : 'AVAILABLE',
          blockReason: s.blockReason,
          booking: liveBooking ? bookingRow(liveBooking, now) : null,
        };
      }),
    }));
  }

  async list(
    venueId: string,
    q: {
      date?: string;
      from?: string;
      to?: string;
      state?: string;
      channel?: string;
      search?: string;
      page: number;
    },
  ) {
    const now = new Date();
    const range = q.date
      ? bounds(q.date)
      : q.from || q.to
        ? (({ from, end }) => ({ start: from, end }))(dateRange(q))
        : null;
    const where: Prisma.BookingWhereInput = {
      venueId,
      ...(range ? { startsAt: { gte: range.start, lt: range.end } } : {}),
      ...(q.channel ? { channel: q.channel } : {}),
      ...(q.search
        ? {
            OR: [
              { code: { contains: q.search.toUpperCase() } },
              { user: { phone: { contains: q.search } } },
              { user: { name: { contains: q.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
      ...(q.state === 'CANCELLED'
        ? { status: { in: ['CANCELLED', 'REFUND_PENDING', 'REFUNDED'] } }
        : q.state
          ? live(now)
          : { status: { not: 'EXPIRED' } }),
    };
    const rows = await this.db.booking.findMany({
      where,
      include: rowInclude,
      orderBy: { startsAt: q.date ? 'asc' : 'desc' },
      take: 1000,
    });
    const mapped = rows
      .map((r) => bookingRow(r, now))
      .filter(
        (r) =>
          !q.state ||
          q.state === 'CANCELLED' ||
          r.state === q.state ||
          (q.state === 'UPCOMING' && r.state === 'AWAITING_PAYMENT'),
      );
    const size = 30;
    return {
      total: mapped.length,
      page: q.page,
      pageSize: size,
      rows: mapped.slice((q.page - 1) * size, q.page * size),
    };
  }

  async detail(bookingId: string) {
    const now = new Date();
    const b = await this.db.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: {
        ...rowInclude,
        venue: { select: { id: true, name: true, location: true, city: true, application: true } },
        hours: { orderBy: { startsAt: 'asc' } },
        equipment: { include: { equipment: { select: { name: true } } } },
        venuePayments: { orderBy: { createdAt: 'asc' } },
      },
    });
    return {
      ...bookingRow(b, now),
      venue: b.venue,
      courtTotal: b.courtTotal,
      equipmentTotal: b.equipmentTotal,
      discount: b.discount,
      createdAt: b.createdAt.toISOString(),
      hours: b.hours.map((h) => ({
        startsAt: h.startsAt.toISOString(),
        endsAt: h.endsAt.toISOString(),
        price: h.price,
      })),
      equipment: b.equipment.map((e) => ({
        name: e.equipment.name,
        quantity: e.quantity,
        unitPrice: e.unitPrice,
        size: e.size,
      })),
      payments: [
        ...(b.payment?.status === 'VERIFIED'
          ? [
              {
                kind: b.payment.provider === 'cash' ? 'COUNTER' : 'ONLINE',
                method: b.payment.provider === 'cash' ? 'CASH' : 'ESEWA',
                amount: b.payment.amount,
                at: null as string | null,
              },
            ]
          : []),
        ...b.venuePayments.map((p) => ({
          kind: 'COUNTER',
          method: p.method,
          amount: p.amount,
          at: p.createdAt.toISOString(),
          note: p.note,
        })),
      ],
      canCheckIn: canCheckIn(b.status, b.startsAt, b.endsAt, now),
      canCancel: b.channel !== 'APP' && b.status === 'CONFIRMED' && b.startsAt > now,
    };
  }

  async counterBooking(
    userId: string,
    venueId: string,
    input: {
      slotIds: string[];
      customerName: string;
      customerPhone: string;
      channel: 'WALK_IN' | 'PHONE';
      equipment: { equipmentId: string; quantity: number; size?: string }[];
      couponCode?: string;
      paidNow: number;
      method: (typeof METHODS)[number];
      note?: string;
    },
    key: string,
  ) {
    const slots = await this.db.slot.findMany({
      where: { id: { in: input.slotIds } },
      include: { court: true },
    });
    if (slots.length !== input.slotIds.length || slots.some((s) => s.court.venueId !== venueId))
      throw new ForbiddenException('Choose free slots at this venue.');
    const customer = await this.db.user.upsert({
      where: { phone: input.customerPhone },
      update: {},
      create: { phone: input.customerPhone, name: input.customerName },
    });
    if (customer.suspendedAt) throw new ConflictException('This customer account is suspended.');
    const reservation = await this.bookings.create(
      customer.id,
      createBookingSchema.parse({
        slotId: input.slotIds[0],
        ...(input.slotIds.length > 1 ? { slotIds: input.slotIds } : {}),
        equipment: input.equipment,
        ...(input.couponCode ? { couponCode: input.couponCode } : {}),
      }),
      key,
      { walkIn: true },
    );
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${reservation.id}::uuid FOR UPDATE`;
      const b = await tx.booking.findUniqueOrThrow({
        where: { id: reservation.id },
        include: { payment: true },
      });
      if (b.status === 'CONFIRMED' && b.channel === input.channel) return; // idempotent retry
      if (b.status !== 'PAYMENT_PENDING' || b.expiresAt <= new Date() || b.payment)
        throw new ConflictException('This reservation can no longer be recorded at the counter.');
      if (input.paidNow > b.total)
        throw new ConflictException('Paid amount is more than the booking total.');
      await tx.booking.update({
        where: { id: b.id },
        data: {
          status: 'CONFIRMED',
          confirmedAt: new Date(),
          channel: input.channel,
          // `advance` is the online-paid part; counter money is tracked in VenuePayment.
          advance: 0,
          remaining: b.total,
          qrHash: fingerprint(qrToken(b.id)),
        },
      });
      await tx.commissionEntry.create({
        data: { bookingId: b.id, amount: b.commission, venueSettlement: b.total - b.commission },
      });
      if (input.paidNow > 0)
        await tx.venuePayment.create({
          data: {
            bookingId: b.id,
            venueId,
            amount: input.paidNow,
            method: input.method,
            note: input.note,
            recordedById: userId,
          },
        });
      await audit(tx, {
        actorType: 'user',
        actorId: userId,
        action: input.channel === 'PHONE' ? 'pos.phone_booking' : 'pos.walk_in_booking',
        entityType: 'Booking',
        entityId: b.id,
        after: { total: b.total, paidNow: input.paidNow, method: input.method },
      });
      await enqueuePush(tx, {
        userId: customer.id,
        title: 'Your court is booked!',
        body: 'The venue has confirmed your booking. Open Kheldim for your pass.',
        reference: `confirmed:${b.id}`,
        type: 'booking_confirmed',
        targetId: b.id,
      });
    });
    this.feed?.announce(venueId);
    return this.detail(reservation.id);
  }

  async collect(
    userId: string,
    bookingId: string,
    input: { amount: number; method: (typeof METHODS)[number]; note?: string },
  ) {
    const booking = await this.bookingAccess(userId, bookingId, 'CASHIER');
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId}::uuid FOR UPDATE`;
      const b = await tx.booking.findUniqueOrThrow({
        where: { id: bookingId },
        include: { payment: true, venuePayments: true },
      });
      if (!PAID.includes(b.status as (typeof PAID)[number]))
        throw new ConflictException('Only confirmed bookings can take payments at the counter.');
      const outstanding = b.total - paidOf(b);
      if (input.amount > outstanding)
        throw new ConflictException(
          `Only NPR ${(outstanding / 100).toFixed(2)} is due on this booking.`,
        );
      await tx.venuePayment.create({
        data: {
          bookingId,
          venueId: booking.venueId,
          amount: input.amount,
          method: input.method,
          note: input.note,
          recordedById: userId,
        },
      });
      await audit(tx, {
        actorType: 'user',
        actorId: userId,
        action: 'pos.payment_collected',
        entityType: 'Booking',
        entityId: bookingId,
        after: { amount: input.amount, method: input.method },
      });
    });
    this.feed?.announce(booking.venueId);
    return this.detail(bookingId);
  }

  async checkIn(userId: string, bookingId: string) {
    const booking = await this.bookingAccess(userId, bookingId, 'CASHIER');
    await this.db.$transaction(async (tx) => {
      const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
      if (!canCheckIn(b.status, b.startsAt, b.endsAt, new Date()))
        throw new ConflictException(
          'Check-in opens 30 minutes before the booking and only for confirmed bookings.',
        );
      const changed = await tx.booking.updateMany({
        where: { id: bookingId, status: 'CONFIRMED' },
        data: { status: 'CHECKED_IN' },
      });
      if (!changed.count) throw new ConflictException('Already checked in.');
      await tx.auditEvent.create({
        data: {
          actorId: userId,
          action: 'booking.checked_in',
          entityId: bookingId,
          entityType: 'Booking',
        },
      });
    });
    this.feed?.announce(booking.venueId);
    return this.detail(bookingId);
  }

  /** Counter bookings only; app bookings are cancelled by the player or refunded by Kheldim staff. */
  async cancel(userId: string, bookingId: string, reason: string) {
    const booking = await this.bookingAccess(userId, bookingId, 'CASHIER');
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId}::uuid FOR UPDATE`;
      const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
      if (b.channel === 'APP')
        throw new ConflictException(
          'App bookings are cancelled by the player or by Kheldim support.',
        );
      if (b.status !== 'CONFIRMED' || b.startsAt <= new Date())
        throw new ConflictException('Only upcoming confirmed bookings can be cancelled.');
      await tx.booking.update({
        where: { id: bookingId },
        data: { status: 'CANCELLED', slotId: null },
      });
      await tx.bookingHour.updateMany({ where: { bookingId }, data: { slotId: null } });
      await audit(tx, {
        actorType: 'user',
        actorId: userId,
        action: 'pos.booking_cancelled',
        entityType: 'Booking',
        entityId: bookingId,
        reason,
      });
    });
    this.feed?.announce(booking.venueId);
    return this.detail(bookingId);
  }

  async payments(venueId: string, range: { from: Date; end: Date }) {
    const [online, counter] = await Promise.all([
      this.db.payment.findMany({
        where: {
          status: 'VERIFIED',
          verifiedAt: { gte: range.from, lt: range.end },
          booking: { venueId },
        },
        include: {
          booking: {
            select: { id: true, code: true, courtName: true, user: { select: { name: true } } },
          },
        },
      }),
      this.db.venuePayment.findMany({
        where: { venueId, createdAt: { gte: range.from, lt: range.end } },
        include: {
          booking: {
            select: { id: true, code: true, courtName: true, user: { select: { name: true } } },
          },
        },
      }),
    ]);
    const rows = [
      ...online.map((p) => ({
        id: p.id,
        at: p.verifiedAt!.toISOString(),
        kind: p.provider === 'cash' ? 'COUNTER' : 'ONLINE',
        method: p.provider === 'cash' ? 'CASH' : 'ESEWA',
        amount: p.amount,
        bookingId: p.booking.id,
        code: p.booking.code,
        customerName: p.booking.user.name,
        courtName: p.booking.courtName,
        note: null as string | null,
      })),
      ...counter.map((p) => ({
        id: p.id,
        at: p.createdAt.toISOString(),
        kind: 'COUNTER',
        method: p.method,
        amount: p.amount,
        bookingId: p.booking.id,
        code: p.booking.code,
        customerName: p.booking.user.name,
        courtName: p.booking.courtName,
        note: p.note,
      })),
    ].sort((a, b) => b.at.localeCompare(a.at));
    const byMethod = Object.fromEntries(
      [...new Set(rows.map((r) => r.method))].map((m) => [
        m,
        rows.filter((r) => r.method === m).reduce((s, r) => s + r.amount, 0),
      ]),
    );
    return { total: rows.reduce((s, r) => s + r.amount, 0), byMethod, rows };
  }

  async courts(venueId: string) {
    const now = new Date();
    const courts = await this.db.court.findMany({
      where: { venueId },
      include: { sport: { select: { id: true, name: true } } },
      orderBy: { name: 'asc' },
    });
    const blocks = await this.db.slot.findMany({
      where: {
        court: { venueId },
        blocked: true,
        startsAt: { gte: now, lt: new Date(now.getTime() + 14 * DAY_MS) },
      },
      select: { courtId: true, startsAt: true, blockReason: true },
      orderBy: { startsAt: 'asc' },
    });
    const venue = await this.db.venue.findUniqueOrThrow({ where: { id: venueId } });
    return {
      venue: {
        openingHour: venue.openingHour,
        closingHour: venue.closingHour,
        cancellationHours: venue.cancellationHours,
        amenities: venue.amenities,
        image: venue.image,
        name: venue.name,
        location: venue.location,
        city: venue.city,
      },
      courts: courts.map((c) => ({
        id: c.id,
        name: c.name,
        format: c.format,
        sport: c.sport,
        basePrice: c.basePrice,
        active: c.active,
        blocks: blocks
          .filter((b) => b.courtId === c.id)
          .map((b) => ({ startsAt: b.startsAt.toISOString(), reason: b.blockReason })),
      })),
    };
  }

  async updateCourt(
    userId: string,
    courtId: string,
    input: {
      name?: string;
      format?: string;
      basePrice?: number;
      active?: boolean;
      applyToFutureSlots?: boolean;
    },
  ) {
    const court = await this.db.court.findUnique({ where: { id: courtId } });
    if (!court) throw new NotFoundException('Court not found');
    await this.access(userId, court.venueId, 'MANAGER');
    const result = await this.db.$transaction(async (tx) => {
      if (input.active === false) {
        const upcoming = await tx.bookingHour.count({
          where: {
            slot: { courtId },
            startsAt: { gt: new Date() },
            booking: { status: { in: [...PAID] } },
          },
        });
        if (upcoming)
          throw new ConflictException(
            `This court has ${upcoming} upcoming booked hours. Move or cancel them first.`,
          );
      }
      const { applyToFutureSlots, ...changes } = input;
      const updated = await tx.court.update({ where: { id: courtId }, data: changes });
      // The new base price applies wherever no price rule sets the hour.
      const repriced =
        input.basePrice !== undefined && applyToFutureSlots
          ? await reprice(tx, court.venueId, courtId)
          : 0;
      await audit(tx, {
        actorType: 'user',
        actorId: userId,
        action: 'pos.court_updated',
        entityType: 'Court',
        entityId: courtId,
        before: {
          name: court.name,
          format: court.format,
          basePrice: court.basePrice,
          active: court.active,
        },
        after: { ...changes, repriced },
      });
      return { ...updated, repriced };
    });
    this.feed?.announce(court.venueId);
    return result;
  }

  /**
   * Blocks or reopens any set of hours, optionally repeated over following days
   * (e.g. 6–9 AM and 1–3 PM, every day for a week). Booked hours are never blocked.
   */
  async block(
    userId: string,
    courtId: string,
    input: { date: string; hours: number[]; days: number; reason?: string },
    unblock: boolean,
  ) {
    const court = await this.db.court.findUnique({ where: { id: courtId } });
    if (!court) throw new NotFoundException('Court not found');
    await this.access(userId, court.venueId, 'MANAGER');
    const starts = Array.from({ length: input.days }, (_, d) => addDays(input.date, d)).flatMap(
      (date) =>
        input.hours.map((h) => new Date(`${date}T${String(h).padStart(2, '0')}:00:00+05:45`)),
    );
    const result = await this.db.$transaction(async (tx) => {
      const chosen = { courtId, startsAt: { in: starts, gt: new Date() } };
      const changed = unblock
        ? await tx.slot.updateMany({
            where: { ...chosen, blocked: true },
            data: { blocked: false, blockReason: null },
          })
        : await tx.slot.updateMany({
            where: { ...chosen, blocked: false, booking: null, reservation: null },
            data: { blocked: true, blockReason: input.reason ?? 'Maintenance' },
          });
      const skipped = unblock ? 0 : await tx.slot.count({ where: { ...chosen, blocked: false } });
      await audit(tx, {
        actorType: 'user',
        actorId: userId,
        action: unblock ? 'pos.court_unblocked' : 'pos.court_blocked',
        entityType: 'Court',
        entityId: courtId,
        after: { ...input, changed: changed.count, skipped },
      });
      return { changed: changed.count, skippedBooked: skipped };
    });
    this.feed?.announce(court.venueId);
    return result;
  }

  /** Sport categories an owner can file courts under (Kheldim's sports list). */
  sports() {
    return this.db.sport.findMany({
      select: { id: true, name: true, icon: true },
      orderBy: { name: 'asc' },
    });
  }

  /**
   * Adds a court under a sport category. A category that is not on Kheldim's list yet is
   * created, so players can find it too. Bookable hours start right away for approved venues.
   */
  async createCourt(
    userId: string,
    venueId: string,
    input: {
      name: string;
      format: string;
      basePrice: number;
      sportId?: string;
      sportName?: string;
    },
  ) {
    const { venue } = await this.access(userId, venueId, 'MANAGER');
    const result = await this.db.$transaction(async (tx) => {
      let sport = input.sportId
        ? await tx.sport.findUnique({ where: { id: input.sportId } })
        : await tx.sport.findFirst({
            where: { name: { equals: input.sportName!, mode: 'insensitive' } },
          });
      if (input.sportId && !sport) throw new NotFoundException('Choose a sport category.');
      if (!sport) {
        const name = input.sportName!;
        const id = name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        sport = await tx.sport.upsert({
          where: { id },
          update: {},
          create: { id, name, icon: sportIcon(name) },
        });
      }
      const court = await tx.court.create({
        data: {
          id: `${venueId}-${randomUUID().slice(0, 8)}`,
          venueId,
          sportId: sport.id,
          name: input.name,
          format: input.format,
          basePrice: input.basePrice,
        },
      });
      let hours = 0;
      if (venue.status === 'APPROVED') {
        const open = venue.openingHour ?? DEFAULT_OPEN;
        const close = venue.closingHour ?? DEFAULT_CLOSE;
        const now = Date.now();
        const rules = await venueRules(tx, venueId);
        const data: Prisma.SlotCreateManyInput[] = [];
        for (let d = 0; d < 14; d++)
          for (let h = open; h < close; h++) {
            const startsAt = new Date(
              `${addDays(nepalDate(), d)}T${String(h).padStart(2, '0')}:00:00+05:45`,
            );
            if (startsAt.getTime() > now)
              data.push({
                courtId: court.id,
                startsAt,
                endsAt: new Date(startsAt.getTime() + 3600000),
                price: slotPrice(court, rules, startsAt),
              });
          }
        hours = (await tx.slot.createMany({ data, skipDuplicates: true })).count;
      }
      await audit(tx, {
        actorType: 'user',
        actorId: userId,
        action: 'pos.court_created',
        entityType: 'Court',
        entityId: court.id,
        after: { ...input, sportId: sport.id, hours },
      });
      return { id: court.id, sport: { id: sport.id, name: sport.name }, hours };
    });
    this.feed?.announce(venueId);
    return result;
  }

  /** The venue's price rules, newest first. */
  priceRules(venueId: string) {
    return this.db.priceRule.findMany({ where: { venueId }, orderBy: { createdAt: 'desc' } });
  }

  /** Adds a price rule and reprices every future unbooked hour it touches. */
  async createPriceRule(
    userId: string,
    venueId: string,
    input: {
      label: string;
      courtId: string | null;
      days: number[];
      date: string | null;
      fromHour: number;
      toHour: number;
      price: number;
    },
  ) {
    await this.access(userId, venueId, 'MANAGER');
    if (input.courtId) {
      const court = await this.db.court.findFirst({ where: { id: input.courtId, venueId } });
      if (!court) throw new NotFoundException('Choose a court at this venue.');
    }
    const result = await this.db.$transaction(async (tx) => {
      const rule = await tx.priceRule.create({ data: { ...input, venueId, createdById: userId } });
      const repriced = await reprice(tx, venueId);
      await audit(tx, {
        actorType: 'user',
        actorId: userId,
        action: 'pos.price_rule_created',
        entityType: 'PriceRule',
        entityId: rule.id,
        after: { ...input, repriced },
      });
      return { rule, repriced };
    });
    this.feed?.announce(venueId);
    return result;
  }

  async deletePriceRule(userId: string, venueId: string, ruleId: string) {
    await this.access(userId, venueId, 'MANAGER');
    const result = await this.db.$transaction(async (tx) => {
      const rule = await tx.priceRule.findFirst({ where: { id: ruleId, venueId } });
      if (!rule) throw new NotFoundException('Price rule not found');
      await tx.priceRule.delete({ where: { id: ruleId } });
      const repriced = await reprice(tx, venueId);
      await audit(tx, {
        actorType: 'user',
        actorId: userId,
        action: 'pos.price_rule_deleted',
        entityType: 'PriceRule',
        entityId: ruleId,
        before: rule,
        after: { repriced },
      });
      return { repriced };
    });
    this.feed?.announce(venueId);
    return result;
  }

  async updateVenue(
    userId: string,
    venueId: string,
    input: {
      openingHour?: number;
      closingHour?: number;
      cancellationHours?: number;
      amenities?: string[];
    },
  ) {
    const { venue } = await this.access(userId, venueId, 'MANAGER');
    const opening = input.openingHour ?? venue.openingHour;
    const closing = input.closingHour ?? venue.closingHour;
    if (opening !== null && closing !== null && opening >= closing)
      throw new ConflictException('Closing time must be after opening time.');
    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.venue.update({ where: { id: venueId }, data: input });
      await audit(tx, {
        actorType: 'user',
        actorId: userId,
        action: 'pos.venue_settings_updated',
        entityType: 'Venue',
        entityId: venueId,
        after: input,
      });
      return row;
    });
    if (updated.status === 'APPROVED') await this.planner.plan(venueId).catch(() => undefined);
    this.feed?.announce(venueId);
    return {
      openingHour: updated.openingHour,
      closingHour: updated.closingHour,
      cancellationHours: updated.cancellationHours,
      amenities: updated.amenities,
    };
  }

  async customers(venueId: string, search?: string) {
    const rows = await this.db.booking.findMany({
      where: {
        venueId,
        status: { in: [...PAID, 'REFUND_PENDING', 'REFUNDED', 'CANCELLED'] },
        ...(search
          ? {
              user: {
                OR: [
                  { name: { contains: search, mode: 'insensitive' } },
                  { phone: { contains: search } },
                ],
              },
            }
          : {}),
      },
      include: rowInclude,
      orderBy: { startsAt: 'desc' },
      take: 5000,
    });
    const people = new Map<
      string,
      {
        id: string;
        name: string;
        phone: string;
        bookings: number;
        spent: number;
        lastVisit: string;
        channels: string[];
      }
    >();
    for (const b of rows) {
      const p = people.get(b.user.id) ?? {
        id: b.user.id,
        name: b.user.name,
        phone: b.user.phone,
        bookings: 0,
        spent: 0,
        lastVisit: b.startsAt.toISOString(),
        channels: [],
      };
      if (PAID.includes(b.status as (typeof PAID)[number])) {
        p.bookings++;
        p.spent += paidOf(b);
      }
      if (!p.channels.includes(b.channel)) p.channels.push(b.channel);
      people.set(b.user.id, p);
    }
    return [...people.values()]
      .sort((a, b) => b.lastVisit.localeCompare(a.lastVisit))
      .slice(0, 500);
  }

  async reports(venueId: string, range: { from: Date; end: Date }) {
    const rows = await this.db.booking.findMany({
      where: { venueId, status: { in: [...PAID] }, startsAt: { gte: range.from, lt: range.end } },
      include: { ...rowInclude, hours: { select: { startsAt: true } } },
    });
    const daily = new Map<string, { date: string; bookings: number; revenue: number }>();
    for (let t = range.from.getTime(); t < range.end.getTime(); t += DAY_MS) {
      const d = nepalDate(new Date(t));
      daily.set(d, { date: d, bookings: 0, revenue: 0 });
    }
    const byCourt = new Map<
      string,
      { court: string; bookings: number; hours: number; revenue: number }
    >();
    const byHour = new Map<number, number>();
    for (const b of rows) {
      const d = daily.get(nepalDate(b.startsAt));
      if (d) {
        d.bookings++;
        d.revenue += b.total;
      }
      const c = byCourt.get(b.courtName) ?? {
        court: b.courtName,
        bookings: 0,
        hours: 0,
        revenue: 0,
      };
      c.bookings++;
      c.hours += Math.max(1, b.hours.length);
      c.revenue += b.total;
      byCourt.set(b.courtName, c);
      for (const h of b.hours.length ? b.hours : [{ startsAt: b.startsAt }])
        byHour.set(hourOf(h.startsAt), (byHour.get(hourOf(h.startsAt)) ?? 0) + 1);
    }
    const payments = await this.payments(venueId, range);
    return {
      totals: {
        bookings: rows.length,
        revenue: rows.reduce((s, b) => s + b.total, 0),
        collected: payments.total,
        discounts: rows.reduce((s, b) => s + b.discount, 0),
        commission: rows.reduce((s, b) => s + b.commission, 0),
      },
      daily: [...daily.values()],
      byCourt: [...byCourt.values()].sort((a, b) => b.revenue - a.revenue),
      byChannel: (['APP', 'WALK_IN', 'PHONE'] as const).map((channel) => ({
        channel,
        bookings: rows.filter((b) => b.channel === channel).length,
        revenue: rows.filter((b) => b.channel === channel).reduce((s, b) => s + b.total, 0),
      })),
      byHour: [...byHour.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([hour, bookings]) => ({ hour, bookings })),
      collectedByMethod: payments.byMethod,
      rows,
    };
  }

  async offers(venueId: string) {
    const rows = await this.db.offer.findMany({
      where: { venueIds: { equals: [venueId] }, fundedBy: 'VENUE' },
      orderBy: { createdAt: 'desc' },
    });
    const used = await this.db.offerRedemption.groupBy({
      by: ['offerId'],
      where: { offerId: { in: rows.map((o) => o.id) }, booking: { status: { in: [...PAID] } } },
      _count: { _all: true },
      _sum: { amount: true },
    });
    const now = new Date();
    return rows.map((o) => ({
      ...o,
      state:
        o.status !== 'ACTIVE'
          ? o.status
          : o.startsAt > now
            ? 'SCHEDULED'
            : o.endsAt <= now
              ? 'EXPIRED'
              : 'ACTIVE',
      redemptions: used.find((u) => u.offerId === o.id)?._count._all ?? 0,
      discountGiven: used.find((u) => u.offerId === o.id)?._sum.amount ?? 0,
    }));
  }

  /** Venue offers are always funded by the venue and valid only at that venue. */
  async createOffer(userId: string, venueId: string, input: z.infer<typeof venueOfferSchema>) {
    try {
      return await this.db.$transaction(async (tx) => {
        const offer = await tx.offer.create({
          data: {
            ...input,
            venueIds: [venueId],
            sportIds: [],
            fundedBy: 'VENUE',
            status: 'ACTIVE',
            createdById: userId,
          },
        });
        await audit(tx, {
          actorType: 'user',
          actorId: userId,
          action: 'pos.offer_created',
          entityType: 'Offer',
          entityId: offer.id,
          after: input,
        });
        return offer;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('That coupon code is already in use. Choose another.');
      throw error;
    }
  }
  async disableOffer(userId: string, venueId: string, offerId: string) {
    const offer = await this.db.offer.findUnique({ where: { id: offerId } });
    if (
      !offer ||
      offer.fundedBy !== 'VENUE' ||
      offer.venueIds.length !== 1 ||
      offer.venueIds[0] !== venueId
    )
      throw new NotFoundException('Offer not found');
    return this.db.$transaction(async (tx) => {
      const updated = await tx.offer.update({
        where: { id: offerId },
        data: { status: 'DISABLED' },
      });
      await audit(tx, {
        actorType: 'user',
        actorId: userId,
        action: 'pos.offer_disabled',
        entityType: 'Offer',
        entityId: offerId,
      });
      return updated;
    });
  }

  async staff(venueId: string) {
    const rows = await this.db.venueStaff.findMany({
      where: { venueId },
      include: { user: { select: { id: true, name: true, phone: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((s) => ({
      userId: s.userId,
      name: s.user.name,
      phone: s.user.phone,
      role: s.role,
      addedAt: s.createdAt.toISOString(),
    }));
  }
  async addStaff(
    userId: string,
    venueId: string,
    input: { name: string; phone: string; role: 'MANAGER' | 'CASHIER' },
  ) {
    const { venue } = await this.access(userId, venueId, 'OWNER');
    const person = await this.db.user.upsert({
      where: { phone: input.phone },
      update: {},
      create: { phone: input.phone, name: input.name },
    });
    if (person.id === venue.ownerId)
      throw new ConflictException('The owner already has full access.');
    return this.db.$transaction(async (tx) => {
      const row = await tx.venueStaff.upsert({
        where: { venueId_userId: { venueId, userId: person.id } },
        create: { venueId, userId: person.id, role: input.role, addedById: userId },
        update: { role: input.role },
      });
      await audit(tx, {
        actorType: 'user',
        actorId: userId,
        action: 'pos.staff_saved',
        entityType: 'Venue',
        entityId: venueId,
        after: { staffUserId: person.id, role: input.role },
      });
      return {
        userId: row.userId,
        name: person.name,
        phone: person.phone,
        role: row.role,
        addedAt: row.createdAt.toISOString(),
      };
    });
  }
  async removeStaff(userId: string, venueId: string, staffUserId: string) {
    await this.access(userId, venueId, 'OWNER');
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.venueStaff.deleteMany({ where: { venueId, userId: staffUserId } });
      if (!count) throw new NotFoundException('Staff member not found');
      await audit(tx, {
        actorType: 'user',
        actorId: userId,
        action: 'pos.staff_removed',
        entityType: 'Venue',
        entityId: venueId,
        after: { staffUserId },
      });
      return null;
    });
  }
}

const venueOfferSchema = z
  .object({
    code: couponCodeSchema,
    name: z.string().trim().min(3).max(80),
    type: z.enum(['PERCENTAGE', 'FIXED']),
    value: z.number().int().positive(),
    maxDiscount: z.number().int().positive().nullable().default(null),
    minAmount: z.number().int().min(0).default(0),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    totalLimit: z.number().int().positive().nullable().default(null),
    perUserLimit: z.number().int().min(1).max(100).default(1),
    firstBookingOnly: z.boolean().default(false),
  })
  .strict()
  .refine((v) => v.endsAt > v.startsAt, 'The end date must be after the start date')
  .refine((v) => v.type !== 'PERCENTAGE' || v.value <= 10000, 'A percentage cannot exceed 100%');
const venueId = z.string().min(1).max(120);
const reason = z.string().trim().min(3).max(300);

@ApiTags('Owner POS')
@ApiBearerAuth()
@Controller('owner')
export class OwnerPosController {
  constructor(@Inject(OwnerPosService) private pos: OwnerPosService) {}
  @Get('workspaces') workspaces(@Req() req: AuthRequest) {
    return this.pos.workspaces(req.user.id).then(ok);
  }
  @Get('me') me(@Req() req: AuthRequest) {
    return this.pos.me(req.user.id).then(ok);
  }
  @Get('venues/:venueId/dashboard') async dashboard(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Query() query: unknown,
  ) {
    const { date } = z.object({ date: day }).parse(query);
    await this.pos.access(req.user.id, venueId.parse(id), 'CASHIER');
    return ok(await this.pos.dashboard(id, date ?? nepalDate()));
  }
  @Get('venues/:venueId/calendar') async calendar(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Query() query: unknown,
  ) {
    const { date } = z.object({ date: day }).parse(query);
    await this.pos.access(req.user.id, venueId.parse(id), 'CASHIER');
    return ok(await this.pos.calendar(id, date ?? nepalDate()));
  }
  @Get('venues/:venueId/bookings') async list(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Query() query: unknown,
  ) {
    const q = z
      .object({
        date: day,
        from: day,
        to: day,
        state: z
          .enum(['UPCOMING', 'IN_PLAY', 'CHECKED_IN', 'COMPLETED', 'AWAITING_PAYMENT', 'CANCELLED'])
          .optional(),
        channel: z.enum(['APP', 'WALK_IN', 'PHONE']).optional(),
        search: z.string().trim().max(80).optional(),
        page: z.coerce.number().int().min(1).max(500).default(1),
      })
      .parse(query);
    await this.pos.access(req.user.id, venueId.parse(id), 'CASHIER');
    return ok(await this.pos.list(id, q));
  }
  @Get('bookings/:id') async detail(@Req() req: AuthRequest, @Param('id') id: string) {
    const bookingId = z.string().uuid().parse(id);
    const booking = await this.pos.detail(bookingId).catch(() => null);
    if (!booking) throw new NotFoundException('Booking not found');
    await this.pos.access(req.user.id, booking.venue.id, 'CASHIER');
    return ok(booking);
  }
  @Post('venues/:venueId/counter-bookings') async counter(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string,
  ) {
    const input = z
      .object({
        slotIds: z.array(z.string().uuid()).min(1).max(15),
        customerName: z.string().trim().min(2).max(80),
        customerPhone: phoneSchema,
        channel: z.enum(['WALK_IN', 'PHONE']),
        equipment: z.array(equipmentSelectionSchema).max(12).default([]),
        couponCode: couponCodeSchema.optional(),
        paidNow: z.number().int().min(0).max(10_000_000),
        method: z.enum(METHODS).default('CASH'),
        note: z.string().trim().max(200).optional(),
      })
      .strict()
      .parse(body);
    await this.pos.access(req.user.id, venueId.parse(id), 'CASHIER');
    return ok(await this.pos.counterBooking(req.user.id, id, input, z.string().uuid().parse(key)));
  }
  @Post('bookings/:id/payments') collect(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({
        amount: z.number().int().positive().max(10_000_000),
        method: z.enum(METHODS),
        note: z.string().trim().max(200).optional(),
      })
      .strict()
      .parse(body);
    return this.pos.collect(req.user.id, z.string().uuid().parse(id), input).then(ok);
  }
  @Post('bookings/:id/check-in') checkIn(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.pos.checkIn(req.user.id, z.string().uuid().parse(id)).then(ok);
  }
  @Post('bookings/:id/cancel') cancel(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.pos
      .cancel(
        req.user.id,
        z.string().uuid().parse(id),
        z.object({ reason }).strict().parse(body).reason,
      )
      .then(ok);
  }
  @Get('venues/:venueId/payments') async payments(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Query() query: unknown,
  ) {
    const range = dateRange(z.object({ from: day, to: day }).parse(query));
    await this.pos.access(req.user.id, venueId.parse(id), 'CASHIER');
    return ok(await this.pos.payments(id, range));
  }
  @Get('venues/:venueId/courts') async courts(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
  ) {
    await this.pos.access(req.user.id, venueId.parse(id), 'CASHIER');
    return ok(await this.pos.courts(id));
  }
  @Get('sports') sports() {
    return this.pos.sports().then(ok);
  }
  @Get('venues/:venueId/price-rules') async priceRules(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
  ) {
    await this.pos.access(req.user.id, venueId.parse(id), 'CASHIER');
    return ok(await this.pos.priceRules(id));
  }
  @Post('venues/:venueId/price-rules') createPriceRule(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Body() body: unknown,
  ) {
    return this.pos
      .createPriceRule(req.user.id, venueId.parse(id), priceRuleSchema.parse(body))
      .then(ok);
  }
  @Delete('venues/:venueId/price-rules/:ruleId') deletePriceRule(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Param('ruleId') ruleId: string,
  ) {
    return this.pos
      .deletePriceRule(req.user.id, venueId.parse(id), z.string().uuid().parse(ruleId))
      .then(ok);
  }
  @Post('venues/:venueId/courts') createCourt(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({
        name: z.string().trim().min(1).max(40),
        format: z.string().trim().min(1).max(60),
        basePrice: z.number().int().min(10000).max(5_000_000),
        sportId: z.string().trim().min(1).max(50).optional(),
        sportName: z
          .string()
          .trim()
          .min(2)
          .max(30)
          .regex(/^[A-Za-z][A-Za-z0-9 &'-]*$/, 'Use letters, numbers and spaces for the category')
          .transform((s) => s.replace(/\s+/g, ' '))
          .optional(),
      })
      .strict()
      .refine((v) => !!v.sportId !== !!v.sportName, 'Choose a sport category or name a new one')
      .parse(body);
    return this.pos.createCourt(req.user.id, venueId.parse(id), input).then(ok);
  }
  @Patch('courts/:courtId') updateCourt(
    @Req() req: AuthRequest,
    @Param('courtId') courtId: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({
        name: z.string().trim().min(1).max(40).optional(),
        format: z.string().trim().min(1).max(60).optional(),
        basePrice: z.number().int().min(10000).max(5_000_000).optional(),
        active: z.boolean().optional(),
        applyToFutureSlots: z.boolean().optional(),
      })
      .strict()
      .parse(body);
    return this.pos
      .updateCourt(req.user.id, z.string().min(1).max(160).parse(courtId), input)
      .then(ok);
  }
  @Post('courts/:courtId/blocks') block(
    @Req() req: AuthRequest,
    @Param('courtId') courtId: string,
    @Body() body: unknown,
  ) {
    return this.pos.block(req.user.id, courtId, blockSchema.parse(body), false).then(ok);
  }
  @Delete('courts/:courtId/blocks') unblock(
    @Req() req: AuthRequest,
    @Param('courtId') courtId: string,
    @Body() body: unknown,
  ) {
    return this.pos.block(req.user.id, courtId, blockSchema.parse(body), true).then(ok);
  }
  @Patch('venues/:venueId') updateVenue(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({
        openingHour: z.number().int().min(0).max(23).optional(),
        closingHour: z.number().int().min(1).max(24).optional(),
        cancellationHours: z.number().int().min(0).max(168).optional(),
        amenities: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
      })
      .strict()
      .parse(body);
    return this.pos.updateVenue(req.user.id, venueId.parse(id), input).then(ok);
  }
  @Get('venues/:venueId/customers') async customers(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Query() query: unknown,
  ) {
    const { q } = z.object({ q: z.string().trim().max(80).optional() }).parse(query);
    await this.pos.access(req.user.id, venueId.parse(id), 'CASHIER');
    return ok(await this.pos.customers(id, q));
  }
  @Get('venues/:venueId/reports') async reports(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Query() query: unknown,
  ) {
    const range = dateRange(z.object({ from: day, to: day }).parse(query));
    await this.pos.access(req.user.id, venueId.parse(id), 'MANAGER');
    const { rows: _rows, ...report } = await this.pos.reports(id, range);
    return ok(report);
  }
  @Get('venues/:venueId/reports/export') async export(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Query() query: unknown,
    @Res() res: Response,
  ) {
    const range = dateRange(z.object({ from: day, to: day }).parse(query));
    await this.pos.access(req.user.id, venueId.parse(id), 'MANAGER');
    const { rows } = await this.pos.reports(id, range);
    const rupees = (p: number) => (p / 100).toFixed(2);
    const body = csv([
      [
        'Booking code',
        'Customer',
        'Phone',
        'Court',
        'Starts',
        'Channel',
        'Status',
        'Total (NPR)',
        'Paid (NPR)',
        'Discount (NPR)',
      ],
      ...rows.map((b) => [
        b.code,
        b.user.name,
        b.user.phone,
        b.courtName,
        b.startsAt.toISOString(),
        b.channel,
        b.status,
        rupees(b.total),
        rupees(paidOf(b)),
        rupees(b.discount),
      ]),
    ]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="kheldim-bookings-${range.from.toISOString().slice(0, 10)}.csv"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.send(`﻿${body}`);
  }
  @Get('venues/:venueId/offers') async offers(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
  ) {
    await this.pos.access(req.user.id, venueId.parse(id), 'CASHIER');
    return ok(await this.pos.offers(id));
  }
  @Post('venues/:venueId/offers') async createOffer(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Body() body: unknown,
  ) {
    const input = venueOfferSchema.parse(body);
    await this.pos.access(req.user.id, venueId.parse(id), 'MANAGER');
    return ok(await this.pos.createOffer(req.user.id, id, input));
  }
  @Post('venues/:venueId/offers/:offerId/disable') async disableOffer(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Param('offerId') offerId: string,
  ) {
    await this.pos.access(req.user.id, venueId.parse(id), 'MANAGER');
    return ok(await this.pos.disableOffer(req.user.id, id, z.string().uuid().parse(offerId)));
  }
  @Get('venues/:venueId/staff') async staff(@Req() req: AuthRequest, @Param('venueId') id: string) {
    await this.pos.access(req.user.id, venueId.parse(id), 'OWNER');
    return ok(await this.pos.staff(id));
  }
  @Post('venues/:venueId/staff') addStaff(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({
        name: z.string().trim().min(2).max(80),
        phone: phoneSchema,
        role: z.enum(['MANAGER', 'CASHIER']),
      })
      .strict()
      .parse(body);
    return this.pos.addStaff(req.user.id, venueId.parse(id), input).then(ok);
  }
  @Delete('venues/:venueId/staff/:userId') removeStaff(
    @Req() req: AuthRequest,
    @Param('venueId') id: string,
    @Param('userId') userId: string,
  ) {
    return this.pos
      .removeStaff(req.user.id, venueId.parse(id), z.string().uuid().parse(userId))
      .then(ok);
  }
}
/** A price for some weekdays or one holiday date, over an hour window, for one court or all. */
const priceRuleSchema = z
  .object({
    label: z.string().trim().min(2).max(40),
    courtId: z.string().min(1).max(160).nullable().default(null),
    days: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((d) => d >= nepalDate(), 'Choose today or a later date')
      .nullable()
      .default(null),
    fromHour: z.number().int().min(0).max(23),
    toHour: z.number().int().min(1).max(24),
    price: z.number().int().min(10000).max(5_000_000),
  })
  .strict()
  .refine((v) => v.toHour > v.fromHour, 'The end time must be after the start time')
  .refine((v) => (v.date ? v.days.length === 0 : v.days.length > 0), 'Choose weekdays or one date')
  .transform((v) => ({ ...v, days: [...new Set(v.days)].sort((a, b) => a - b) }));

/** Either any set of `hours` (start hours, e.g. [6,7,8,13,14]) or one `fromHour`–`toHour` range. */
const blockSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    hours: z.array(z.number().int().min(0).max(23)).min(1).max(24).optional(),
    fromHour: z.number().int().min(0).max(23).optional(),
    toHour: z.number().int().min(1).max(24).optional(),
    days: z.number().int().min(1).max(30).default(1),
    reason: z.string().trim().min(2).max(80).optional(),
  })
  .strict()
  .transform((v, ctx) => {
    const hours =
      v.hours ??
      (v.fromHour !== undefined && v.toHour !== undefined && v.toHour > v.fromHour
        ? Array.from({ length: v.toHour - v.fromHour }, (_, i) => v.fromHour! + i)
        : null);
    if (!hours) {
      ctx.addIssue({ code: 'custom', message: 'Choose the hours to block or reopen.' });
      return z.NEVER;
    }
    return {
      date: v.date,
      hours: [...new Set(hours)].sort((a, b) => a - b),
      days: v.days,
      reason: v.reason,
    };
  });
