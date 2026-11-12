import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  canCheckIn,
  phoneSchema,
  equipmentSelectionSchema,
  createBookingSchema,
} from '@kheldim/domain';
import { Database, ok } from './core';
import { type AuthRequest } from './auth';
import { BookingService, bookingDto, bookingInclude, fingerprint, qrToken } from './bookings';
import { CatalogService } from './catalog';
import { enqueuePush } from './push-events';
@ApiTags('Venue owner')
@ApiBearerAuth()
@Controller('owner')
export class OwnerController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(BookingService) private bookingsService: BookingService,
    @Inject(CatalogService) private catalog: CatalogService,
  ) {}
  private assertOwner(req: AuthRequest) {
    if (req.user.role !== 'VENUE_OWNER')
      throw new ForbiddenException('Venue owner access required');
  }
  @Get('venues') async venues(@Req() req: AuthRequest) {
    this.assertOwner(req);
    return ok(await this.catalog.venues(undefined, undefined, req.user.id));
  }
  @Post('walk-ins') async walkIn(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string,
  ) {
    this.assertOwner(req);
    const input = z
      .object({
        slotId: z.string().uuid(),
        name: z.string().trim().min(2).max(80),
        phone: phoneSchema,
        equipment: z.array(equipmentSelectionSchema).max(12).default([]),
      })
      .strict()
      .parse(body);
    z.string().uuid().parse(key);
    const slot = await this.db.slot.findUnique({
      where: { id: input.slotId },
      include: { court: { include: { venue: true } } },
    });
    if (!slot || slot.court.venue.ownerId !== req.user.id)
      throw new ForbiddenException('You can only record bookings for your own venue');
    const customer = await this.db.user.upsert({
      where: { phone: input.phone },
      update: {},
      create: { phone: input.phone, name: input.name },
    });
    const selection = createBookingSchema.parse({
      slotId: input.slotId,
      equipment: input.equipment,
    });
    const reservation = await this.bookingsService.create(customer.id, selection, key, {
      walkIn: true,
    });
    const result = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${reservation.id}::uuid FOR UPDATE`;
      const booking = await tx.booking.findUniqueOrThrow({
        where: { id: reservation.id },
        include: { ...bookingInclude, payment: true },
      });
      if (booking.status === 'CONFIRMED' && booking.payment?.provider === 'cash') return booking;
      if (
        booking.status !== 'PAYMENT_PENDING' ||
        booking.expiresAt <= new Date() ||
        booking.payment
      )
        throw new ConflictException('This reservation can no longer be recorded as a cash booking');
      await tx.payment.create({
        data: {
          bookingId: booking.id,
          provider: 'cash',
          amount: booking.total,
          status: 'VERIFIED',
          providerReference: `cash-${booking.id}`,
          verifiedAt: new Date(),
        },
      });
      const confirmed = await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: 'CONFIRMED',
          confirmedAt: new Date(),
          channel: 'WALK_IN',
          advance: booking.total,
          remaining: 0,
          qrHash: fingerprint(qrToken(booking.id)),
        },
        include: bookingInclude,
      });
      await tx.commissionEntry.create({
        data: {
          bookingId: booking.id,
          amount: booking.commission,
          venueSettlement: booking.total - booking.commission,
        },
      });
      await tx.auditEvent.create({
        data: { actorId: req.user.id, action: 'owner.cash_booking_recorded', entityId: booking.id },
      });
      await enqueuePush(tx, {
        userId: customer.id,
        title: 'Your court is booked!',
        body: 'The venue has confirmed your booking. Open Keldim for your pass.',
        reference: `confirmed:${booking.id}`,
        type: 'booking_confirmed',
        targetId: booking.id,
      });
      return confirmed;
    });
    return ok({
      ...bookingDto(result),
      customerName: customer.name,
      customerPhone: customer.phone,
      source: 'WALK_IN' as const,
    });
  }
  @Get('bookings') async bookings(@Req() req: AuthRequest) {
    this.assertOwner(req);
    return ok(
      (
        await this.db.booking.findMany({
          where: { venue: { ownerId: req.user.id } },
          include: {
            venue: true,
            hours: true,
            user: { select: { name: true, phone: true } },
            payment: { select: { provider: true } },
          },
          orderBy: { startsAt: 'desc' },
          take: 100,
        })
      ).map((row) => ({
        ...bookingDto(row),
        customerName: row.user.name,
        customerPhone: row.user.phone,
        source: row.payment?.provider === 'cash' ? 'WALK_IN' : 'APP',
      })),
    );
  }
  @Get('overview') async overview(@Req() req: AuthRequest) {
    this.assertOwner(req);
    const rows = await this.db.booking.findMany({
      where: { venue: { ownerId: req.user.id } },
      take: 10000,
    });
    return ok({
      bookings: rows.length,
      confirmed: rows.filter((r) => ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'].includes(r.status))
        .length,
      collected: rows
        .filter((r) => ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'].includes(r.status))
        .reduce((sum, r) => sum + r.advance, 0),
      pendingBalance: rows
        .filter((r) => ['CONFIRMED', 'CHECKED_IN'].includes(r.status))
        .reduce((sum, r) => sum + r.remaining, 0),
    });
  }
  @Post('check-in') async checkIn(@Req() req: AuthRequest, @Body() body: unknown) {
    this.assertOwner(req);
    const input = z
      .object({ code: z.string().max(80).optional(), token: z.string().max(200).optional() })
      .strict()
      .refine((v) => Boolean(v.code) !== Boolean(v.token), 'Provide a code or QR token')
      .parse(body);
    return this.db.$transaction(async (tx) => {
      const booking = await tx.booking.findFirst({
        where: {
          venue: { ownerId: req.user.id },
          ...(input.token
            ? { qrHash: fingerprint(input.token) }
            : { code: input.code!.trim().toUpperCase() }),
        },
      });
      if (!booking) throw new ConflictException('No valid booking for your venue');
      if (!canCheckIn(booking.status, booking.startsAt, booking.endsAt, new Date()))
        throw new ConflictException(
          'Pass is not valid now, was cancelled, or has already been used',
        );
      const changed = await tx.booking.updateMany({
        where: { id: booking.id, status: 'CONFIRMED' },
        data: { status: 'CHECKED_IN' },
      });
      if (!changed.count) throw new ConflictException('Pass was already used');
      await tx.auditEvent.create({
        data: { actorId: req.user.id, action: 'booking.checked_in', entityId: booking.id },
      });
      return ok(
        bookingDto(
          await tx.booking.findUniqueOrThrow({
            where: { id: booking.id },
            include: bookingInclude,
          }),
        ),
      );
    });
  }
}
