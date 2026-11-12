import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  Param,
  Post,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, type Booking as Row, type BookingHour, type Venue } from '@prisma/client';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import type Redis from 'ioredis';
import { z } from 'zod';
import {
  createBookingSchema,
  nepalDate,
  quote,
  type Booking,
  type CreateBooking,
} from '@kheldim/domain';
import { Database, REDIS, ok, secret } from './core';
import { type AuthRequest } from './auth';
import { CatalogService } from './catalog';
import { enqueuePush } from './push-events';
import { PlatformSettings } from './admin/settings';
import { applyOffer } from './admin/offers';
import { AvailabilityFeed } from './realtime';
export const qrToken = (id: string) =>
  createHmac('sha256', secret('QR_SECRET')).update(`booking:${id}`).digest('base64url');
export const fingerprint = (value: string) => createHash('sha256').update(value).digest('hex');
export const bookingInclude = {
  venue: true,
  hours: { orderBy: { startsAt: 'asc' } },
  payment: { select: { provider: true, status: true } },
} as const;
export function bookingDto(
  row: Row & {
    venue: Venue;
    hours?: BookingHour[];
    payment?: { provider: string; status?: string } | null;
  },
): Booking {
  return {
    id: row.id,
    source: row.payment?.provider === 'cash' ? 'WALK_IN' : 'APP',
    code: row.code,
    venueId: row.venueId,
    venueName: row.venue.name,
    venueImage: row.venue.image,
    courtName: row.courtName,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    status: row.status,
    total: row.total,
    equipmentTotal: row.equipmentTotal,
    ...(row.discount ? { discount: row.discount } : {}),
    ...(row.hours?.length
      ? {
          timeSlots: row.hours.map((h) => ({
            startsAt: h.startsAt.toISOString(),
            endsAt: h.endsAt.toISOString(),
            price: h.price,
          })),
        }
      : {}),
    advance: row.advance,
    remaining: row.remaining,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    ...(['CONFIRMED', 'CHECKED_IN'].includes(row.status) ? { qrToken: qrToken(row.id) } : {}),
  };
}
@Injectable()
export class BookingService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(REDIS) private redis: Redis,
    @Inject(CatalogService) private catalog: CatalogService,
    // Optional so isolated tests can build the service; the app module always provides it.
    @Optional() @Inject(PlatformSettings) private settings?: PlatformSettings,
    @Optional() @Inject(AvailabilityFeed) private feed?: AvailabilityFeed,
  ) {}
  async create(
    userId: string,
    data: CreateBooking,
    idempotencyKey: string,
    options: { walkIn?: boolean } = {},
  ) {
    const slotIds = [...(data.slotIds ?? [data.slotId])].sort();
    const requestHash = fingerprint(
      JSON.stringify({
        slotId: data.slotId,
        ...(slotIds.length > 1 ? { slotIds } : {}),
        equipment: [...data.equipment].sort((a, b) => a.equipmentId.localeCompare(b.equipmentId)),
        ...(data.couponCode ? { couponCode: data.couponCode } : {}),
      }),
    );
    const previous = await this.db.booking.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
      include: bookingInclude,
    });
    if (previous) {
      if (previous.requestHash !== requestHash)
        throw new ConflictException('Idempotency key was used for a different booking');
      return bookingDto(previous);
    }
    // Emergency control from the admin portal. Venue staff can still record walk-ins.
    const paused = await this.settings?.get('bookingsPaused');
    if (paused?.enabled && !options.walkIn)
      throw new ServiceUnavailableException(
        paused.message || 'New bookings are paused for a short while. Please try again later.',
      );
    const commissionBps =
      (await this.settings?.commissionBps()) ?? Number(process.env.COMMISSION_BPS);
    await this.catalog.expire();
    const lockKey = `slot:${slotIds[0]}`;
    const lockValue = randomUUID();
    if (!(await this.redis.set(lockKey, lockValue, 'EX', 20, 'NX')))
      throw new ConflictException('Someone is reserving this slot. Please refresh availability.');
    try {
      const row = await this.db.$transaction(
        async (tx) => {
          // Row locks cover every selected hour, even when two requests have different first slots.
          await tx.$queryRaw(
            Prisma.sql`SELECT id FROM "Slot" WHERE id IN (${Prisma.join(slotIds.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`,
          );
          const slots = await tx.slot.findMany({
            where: { id: { in: slotIds } },
            include: {
              court: { include: { venue: { select: { status: true } } } },
              booking: true,
              reservation: true,
            },
            orderBy: { startsAt: 'asc' },
          });
          const slot = slots[0];
          const last = slots.at(-1);
          // Only approved venues accept bookings, whichever client calls the API.
          if (slots.some((s) => s.court.venue.status !== 'APPROVED'))
            throw new ConflictException('This venue is not accepting bookings right now.');
          if (
            !slot ||
            !last ||
            slots.length !== slotIds.length ||
            slots.some(
              (s) =>
                s.blocked ||
                !s.court.active ||
                s.booking ||
                s.reservation ||
                s.startsAt <= new Date() ||
                s.courtId !== slot.courtId ||
                nepalDate(s.startsAt) !== nepalDate(slot.startsAt),
            )
          )
            throw new ConflictException('This slot is no longer available');
          if (slots.some((s, i) => i > 0 && s.startsAt < slots[i - 1]!.endsAt))
            throw new ConflictException('Selected slots overlap');
          let equipmentTotal = 0;
          const selections: {
            equipmentId: string;
            quantity: number;
            size?: string;
            unitPrice: number;
          }[] = [];
          // Consistent lock order prevents inventory deadlocks across multi-item bookings.
          for (const selected of [...data.equipment].sort((a, b) =>
            a.equipmentId.localeCompare(b.equipmentId),
          )) {
            await tx.$queryRaw`SELECT id FROM "Equipment" WHERE id=${selected.equipmentId} FOR UPDATE`;
            const item = await tx.equipment.findUnique({ where: { id: selected.equipmentId } });
            if (
              !item ||
              item.venueId !== slot.court.venueId ||
              (item.sizes.length > 0 && (!selected.size || !item.sizes.includes(selected.size)))
            )
              throw new ConflictException('Please choose an available equipment size');
            const reserved = await tx.bookingEquipment.aggregate({
              where: {
                equipmentId: item.id,
                booking: {
                  status: { in: ['PAYMENT_PENDING', 'CONFIRMED', 'CHECKED_IN'] },
                  startsAt: { lt: last.endsAt },
                  endsAt: { gt: slot.startsAt },
                },
              },
              _sum: { quantity: true },
            });
            if ((reserved._sum.quantity ?? 0) + selected.quantity > item.stock)
              throw new ConflictException(`${item.name} is unavailable for this time`);
            equipmentTotal += item.price * selected.quantity;
            selections.push({ ...selected, unitPrice: item.price });
          }
          const courtTotal = slots.reduce((sum, s) => sum + s.price, 0);
          const advanceBps = Number(process.env.ADVANCE_BPS);
          // The coupon is validated and its limits locked in this transaction; client prices are ignored.
          const offer = data.couponCode
            ? await applyOffer(tx, {
                code: data.couponCode,
                userId,
                venueId: slot.court.venueId,
                sportIds: [slot.court.sportId],
                courtTotal,
                equipmentTotal,
                commissionBps,
                advanceBps,
              })
            : null;
          const amounts =
            offer?.amounts ?? quote(courtTotal, equipmentTotal, commissionBps, advanceBps);
          return tx.booking.create({
            data: {
              userId,
              venueId: slot.court.venueId,
              slotId: slot.id,
              originalSlotId: slot.id,
              courtName: slot.court.name,
              startsAt: slot.startsAt,
              endsAt: last.endsAt,
              courtTotal,
              equipmentTotal,
              total: amounts.total,
              advance: amounts.advance,
              remaining: amounts.remaining,
              commission: amounts.commission,
              ...(offer
                ? {
                    discount: offer.discount,
                    offerId: offer.offer.id,
                    discountFundedBy: offer.offer.fundedBy,
                    redemption: {
                      create: { offerId: offer.offer.id, userId, amount: offer.discount },
                    },
                  }
                : {}),
              code: `KHL-${randomBytes(6).toString('hex').toUpperCase()}`,
              idempotencyKey,
              requestHash,
              expiresAt: new Date(Math.min(Date.now() + 10 * 60000, slot.startsAt.getTime())),
              hours: {
                create: slots.map((s) => ({
                  slotId: s.id,
                  startsAt: s.startsAt,
                  endsAt: s.endsAt,
                  price: s.price,
                })),
              },
              equipment: { create: selections },
            },
            include: bookingInclude,
          });
        },
        { timeout: 10000 },
      );
      this.feed?.announce(row.venueId);
      return bookingDto(row);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await this.db.booking.findUnique({
          where: { userId_idempotencyKey: { userId, idempotencyKey } },
          include: bookingInclude,
        });
        if (existing && existing.requestHash === requestHash) return bookingDto(existing);
        throw new ConflictException('Slot already reserved. Please choose another time.');
      }
      throw error;
    } finally {
      await this.redis.eval(
        "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end",
        1,
        lockKey,
        lockValue,
      );
    }
  }
  async list(userId: string) {
    await this.catalog.expire();
    return (
      await this.db.booking.findMany({
        where: { userId },
        include: bookingInclude,
        orderBy: { createdAt: 'desc' },
        take: 100,
      })
    ).map(bookingDto);
  }
  async get(id: string, userId: string) {
    await this.catalog.expire();
    const row = await this.db.booking.findUnique({ where: { id }, include: bookingInclude });
    if (!row) throw new NotFoundException('Booking not found');
    if (row.userId !== userId)
      throw new ForbiddenException('This booking belongs to another player');
    return row;
  }
  async cancel(id: string, userId: string) {
    let freed: string | undefined;
    const result = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${id}::uuid FOR UPDATE`;
      const row = await tx.booking.findUnique({ where: { id }, include: bookingInclude });
      if (!row || row.userId !== userId) throw new NotFoundException('Booking not found');
      if (['CANCELLED', 'EXPIRED', 'REFUND_PENDING', 'REFUNDED'].includes(row.status))
        return bookingDto(row);
      if (!['PAYMENT_PENDING', 'CONFIRMED'].includes(row.status))
        throw new ConflictException('This booking cannot be cancelled');
      if (
        row.status === 'CONFIRMED' &&
        row.startsAt.getTime() - Date.now() < row.venue.cancellationHours * 3600000
      )
        throw new ConflictException(
          `Cancellation requires ${row.venue.cancellationHours} hours notice. Please contact the venue.`,
        );
      const updated = await tx.booking.update({
        where: { id },
        data: { status: row.status === 'CONFIRMED' ? 'REFUND_PENDING' : 'CANCELLED', slotId: null },
        include: bookingInclude,
      });
      await tx.bookingHour.updateMany({ where: { bookingId: id }, data: { slotId: null } });
      await tx.auditEvent.create({
        data: { actorId: userId, action: 'booking.cancelled', entityId: id },
      });
      await enqueuePush(tx, {
        userId: row.userId,
        reference: `cancelled:${id}`,
        type: 'booking_cancelled',
        targetId: id,
        title: 'Booking cancelled',
        body:
          updated.status === 'REFUND_PENDING'
            ? 'Your booking was cancelled. Open Keldim to review the refund status.'
            : 'Your reservation was cancelled. Open Keldim for details.',
      });
      freed = row.venueId;
      return bookingDto(updated);
    });
    if (freed) this.feed?.announce(freed);
    return result;
  }
}
@ApiTags('Bookings')
@ApiBearerAuth()
@Controller('bookings')
export class BookingController {
  constructor(@Inject(BookingService) private bookings: BookingService) {}
  @Post() create(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string,
  ) {
    return this.bookings
      .create(req.user.id, createBookingSchema.parse(body), z.string().uuid().parse(key))
      .then(ok);
  }
  @Get() list(@Req() req: AuthRequest) {
    return this.bookings.list(req.user.id).then(ok);
  }
  @Get(':id') async get(@Req() req: AuthRequest, @Param('id') id: string) {
    return ok(bookingDto(await this.bookings.get(z.string().uuid().parse(id), req.user.id)));
  }
  @Get(':id/qr') async qr(@Req() req: AuthRequest, @Param('id') id: string) {
    const row = await this.bookings.get(z.string().uuid().parse(id), req.user.id);
    if (!['CONFIRMED', 'CHECKED_IN'].includes(row.status))
      throw new ConflictException('Pass is available after payment verification');
    return ok({ token: qrToken(row.id), code: row.code });
  }
  @Post(':id/cancel') cancel(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.bookings.cancel(z.string().uuid().parse(id), req.user.id).then(ok);
  }
}
