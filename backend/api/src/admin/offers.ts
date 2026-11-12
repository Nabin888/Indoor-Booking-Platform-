import {
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Prisma, type Offer } from '@prisma/client';
import { z } from 'zod';
import {
  basisPoints,
  couponCodeSchema,
  discountedQuote,
  type DiscountFunder,
} from '@kheldim/domain';
import { Database, ok } from '../core';
import type { AuthRequest } from '../auth';
import { audit } from './audit';
import { AdminController, Allow, StepUp, type AdminRequest } from './guard';
import { PlatformSettings } from './settings';

/** Online payment must stay meaningful: an offer may not push the advance below NPR 10. */
export const MIN_ADVANCE_AFTER_DISCOUNT = 1000;
const LIVE_BOOKING = { notIn: ['EXPIRED', 'CANCELLED'] } as Prisma.EnumBookingStatusFilter;

export type OfferContext = {
  now: Date;
  venueId: string;
  sportIds: string[];
  courtTotal: number;
  userRedemptions: number;
  totalRedemptions: number;
  priorBookings: number;
};
export function offerState(offer: Pick<Offer, 'status' | 'startsAt' | 'endsAt'>, now = new Date()) {
  if (offer.status === 'DRAFT') return 'DRAFT';
  if (offer.status === 'DISABLED') return 'DISABLED';
  if (offer.startsAt > now) return 'SCHEDULED';
  if (offer.endsAt <= now) return 'EXPIRED';
  return 'ACTIVE';
}
/** Discount on the court price only; equipment is never discounted. */
export function offerDiscount(
  offer: Pick<Offer, 'type' | 'value' | 'maxDiscount'>,
  courtTotal: number,
) {
  const raw = offer.type === 'PERCENTAGE' ? basisPoints(courtTotal, offer.value) : offer.value;
  return Math.max(0, Math.min(raw, offer.maxDiscount ?? raw, courtTotal));
}
/** Returns why the offer cannot apply (undefined = it applies). Pure, so every rule is testable. */
export function offerProblem(offer: Offer, ctx: OfferContext): string | undefined {
  const state = offerState(offer, ctx.now);
  if (state === 'SCHEDULED') return 'This offer has not started yet.';
  if (state === 'EXPIRED') return 'This offer has expired.';
  if (state !== 'ACTIVE') return 'This offer is not available.';
  if (offer.venueIds.length && !offer.venueIds.includes(ctx.venueId))
    return 'This offer is not valid at this venue.';
  if (offer.sportIds.length && !ctx.sportIds.some((s) => offer.sportIds.includes(s)))
    return 'This offer is not valid for this sport.';
  if (ctx.courtTotal < offer.minAmount)
    return 'Your booking does not reach this offer’s minimum amount.';
  if (offer.firstBookingOnly && ctx.priorBookings > 0)
    return 'This offer is for your first booking only.';
  if (ctx.userRedemptions >= offer.perUserLimit) return 'You have already used this offer.';
  if (offer.totalLimit !== null && ctx.totalRedemptions >= offer.totalLimit)
    return 'This offer has been fully redeemed.';
  if (offerDiscount(offer, ctx.courtTotal) <= 0) return 'This offer does not reduce this booking.';
  return undefined;
}

/**
 * Evaluates and (when `lock`) row-locks the offer inside the caller's transaction, so concurrent
 * bookings cannot exceed total or per-user limits. Throws a user-facing ConflictException.
 */
export async function applyOffer(
  tx: Prisma.TransactionClient,
  input: {
    code: string;
    userId: string;
    venueId: string;
    sportIds: string[];
    courtTotal: number;
    equipmentTotal: number;
    commissionBps: number;
    advanceBps: number;
  },
  lock = true,
) {
  if (lock) await tx.$queryRaw`SELECT "id" FROM "Offer" WHERE "code" = ${input.code} FOR UPDATE`;
  const offer = await tx.offer.findUnique({ where: { code: input.code } });
  if (!offer) throw new ConflictException('This coupon code is not valid.');
  const [userRedemptions, totalRedemptions, priorBookings] = await Promise.all([
    tx.offerRedemption.count({
      where: { offerId: offer.id, userId: input.userId, booking: { status: LIVE_BOOKING } },
    }),
    tx.offerRedemption.count({ where: { offerId: offer.id, booking: { status: LIVE_BOOKING } } }),
    offer.firstBookingOnly
      ? tx.booking.count({
          where: {
            userId: input.userId,
            status: { in: ['CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'REFUND_PENDING', 'REFUNDED'] },
          },
        })
      : Promise.resolve(0),
  ]);
  const problem = offerProblem(offer, {
    now: new Date(),
    venueId: input.venueId,
    sportIds: input.sportIds,
    courtTotal: input.courtTotal,
    userRedemptions,
    totalRedemptions,
    priorBookings,
  });
  if (problem) throw new ConflictException(problem);
  const discount = offerDiscount(offer, input.courtTotal);
  const amounts = discountedQuote(
    input.courtTotal,
    input.equipmentTotal,
    input.commissionBps,
    input.advanceBps,
    discount,
    offer.fundedBy as DiscountFunder,
  );
  if (amounts.advance < MIN_ADVANCE_AFTER_DISCOUNT)
    throw new ConflictException('This offer cannot be used on such a small booking.');
  return { offer, discount, amounts };
}

const offerInput = z
  .object({
    code: couponCodeSchema,
    name: z.string().trim().min(3).max(80),
    description: z.string().trim().max(300).optional(),
    type: z.enum(['PERCENTAGE', 'FIXED']),
    /** PERCENTAGE: basis points (1000 = 10%). FIXED: paisa. */
    value: z.number().int().positive(),
    maxDiscount: z.number().int().positive().nullable().default(null),
    minAmount: z.number().int().min(0).default(0),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    totalLimit: z.number().int().positive().nullable().default(null),
    perUserLimit: z.number().int().min(1).max(100).default(1),
    firstBookingOnly: z.boolean().default(false),
    venueIds: z.array(z.string().min(1).max(120)).max(200).default([]),
    sportIds: z.array(z.string().min(1).max(50)).max(50).default([]),
    fundedBy: z.enum(['PLATFORM', 'VENUE']),
  })
  .strict()
  .refine((v) => v.endsAt > v.startsAt, 'The end date must be after the start date')
  .refine((v) => v.type !== 'PERCENTAGE' || v.value <= 10000, 'A percentage cannot exceed 100%');
// Terms customers may already have relied on cannot change after the first redemption.
const LOCKED_AFTER_USE = [
  'code',
  'type',
  'value',
  'maxDiscount',
  'minAmount',
  'fundedBy',
  'firstBookingOnly',
] as const;

@Injectable()
export class OffersService {
  constructor(@Inject(Database) private db: Database) {}
  async list(query: { state?: string; q?: string }) {
    const rows = await this.db.offer.findMany({
      where: query.q
        ? {
            OR: [
              { code: { contains: query.q.toUpperCase() } },
              { name: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {},
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const stats = await this.db.offerRedemption.groupBy({
      by: ['offerId'],
      where: { booking: { status: LIVE_BOOKING } },
      _count: { _all: true },
      _sum: { amount: true },
    });
    const byOffer = new Map(stats.map((s) => [s.offerId, s]));
    return rows
      .map((o) => ({
        ...o,
        state: offerState(o),
        redemptions: byOffer.get(o.id)?._count._all ?? 0,
        discountTotal: byOffer.get(o.id)?._sum.amount ?? 0,
      }))
      .filter((o) => !query.state || o.state === query.state);
  }
  async performance(id: string) {
    const offer = await this.db.offer.findUnique({ where: { id } });
    if (!offer) throw new NotFoundException('Offer not found');
    const rows = await this.db.offerRedemption.findMany({
      where: { offerId: id },
      include: {
        booking: { select: { status: true, total: true, venueId: true, createdAt: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: 10000,
    });
    const live = rows.filter((r) => !['EXPIRED', 'CANCELLED'].includes(r.booking.status));
    const paid = live.filter((r) =>
      ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'].includes(r.booking.status),
    );
    const daily = new Map<string, number>();
    for (const r of paid) {
      const day = r.createdAt.toISOString().slice(0, 10);
      daily.set(day, (daily.get(day) ?? 0) + 1);
    }
    return {
      offer: { ...offer, state: offerState(offer) },
      attempts: rows.length,
      redemptions: live.length,
      paidRedemptions: paid.length,
      uniqueCustomers: new Set(paid.map((r) => r.userId)).size,
      discountTotal: paid.reduce((s, r) => s + r.amount, 0),
      bookingValue: paid.reduce((s, r) => s + r.booking.total, 0),
      daily: [...daily.entries()].map(([date, count]) => ({ date, count })),
    };
  }
  async create(admin: AdminRequest['admin'], input: z.infer<typeof offerInput>) {
    try {
      return await this.db.$transaction(async (tx) => {
        const offer = await tx.offer.create({
          data: { ...input, status: 'DRAFT', createdById: admin.id },
        });
        await audit(tx, {
          actorType: 'admin',
          actorId: admin.id,
          action: 'offer.created',
          entityType: 'Offer',
          entityId: offer.id,
          after: input,
          requestId: admin.requestId,
        });
        return offer;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('An offer with this code already exists.');
      throw error;
    }
  }
  async update(
    admin: AdminRequest['admin'],
    id: string,
    input: Partial<z.infer<typeof offerInput>> & { reason: string },
  ) {
    const { reason, ...changes } = input;
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Offer" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const before = await tx.offer.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Offer not found');
      if (await tx.offerRedemption.count({ where: { offerId: id } })) {
        const locked = LOCKED_AFTER_USE.find((k) => k in changes && changes[k] !== before[k]);
        if (locked)
          throw new ConflictException(
            `${locked} cannot change after customers have used this offer. Disable it and create a new one.`,
          );
      }
      const merged = { ...before, ...changes };
      if (merged.endsAt <= merged.startsAt)
        throw new ConflictException('The end date must be after the start date.');
      if (merged.type === 'PERCENTAGE' && merged.value > 10000)
        throw new ConflictException('A percentage cannot exceed 100%.');
      const offer = await tx.offer.update({ where: { id }, data: changes });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action: 'offer.updated',
        entityType: 'Offer',
        entityId: id,
        before: Object.fromEntries(Object.keys(changes).map((k) => [k, before[k as keyof Offer]])),
        after: changes,
        reason,
        requestId: admin.requestId,
      });
      return offer;
    });
  }
  async setStatus(
    admin: AdminRequest['admin'],
    id: string,
    status: 'ACTIVE' | 'DISABLED',
    reason: string,
  ) {
    return this.db.$transaction(async (tx) => {
      const before = await tx.offer.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Offer not found');
      const offer = await tx.offer.update({ where: { id }, data: { status } });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action: status === 'ACTIVE' ? 'offer.activated' : 'offer.disabled',
        entityType: 'Offer',
        entityId: id,
        before: { status: before.status },
        after: { status, fundedBy: before.fundedBy },
        reason,
        requestId: admin.requestId,
      });
      return offer;
    });
  }
}

const reason = z.string().trim().min(3).max(500);
@AdminController('Offers')
@Controller('admin/offers')
export class AdminOffersController {
  constructor(@Inject(OffersService) private offers: OffersService) {}
  @Allow('offers.view') @Get() list(@Query() query: unknown) {
    const q = z
      .object({
        state: z.enum(['DRAFT', 'SCHEDULED', 'ACTIVE', 'EXPIRED', 'DISABLED']).optional(),
        q: z.string().trim().max(60).optional(),
      })
      .parse(query);
    return this.offers.list(q).then(ok);
  }
  @Allow('offers.view') @Get(':id') performance(@Param('id') id: string) {
    return this.offers.performance(z.string().uuid().parse(id)).then(ok);
  }
  @Allow('offers.manage') @Post() create(@Req() req: AdminRequest, @Body() body: unknown) {
    return this.offers.create(req.admin, offerInput.parse(body)).then(ok);
  }
  @Allow('offers.manage') @Patch(':id') update(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = offerInput
      .innerType()
      .innerType()
      .partial()
      .extend({ reason })
      .strict()
      .parse(body);
    return this.offers.update(req.admin, z.string().uuid().parse(id), input).then(ok);
  }
  /** Activation changes what customers pay (and who funds it), so it needs a fresh MFA check. */
  @Allow('offers.manage') @StepUp() @Post(':id/activate') activate(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z.object({ reason }).strict().parse(body);
    return this.offers
      .setStatus(req.admin, z.string().uuid().parse(id), 'ACTIVE', input.reason)
      .then(ok);
  }
  @Allow('offers.manage') @Post(':id/disable') disable(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z.object({ reason }).strict().parse(body);
    return this.offers
      .setStatus(req.admin, z.string().uuid().parse(id), 'DISABLED', input.reason)
      .then(ok);
  }
}

/** Customer preview. Booking creation re-validates everything inside its own transaction. */
@ApiTags('Offers')
@ApiBearerAuth()
@Controller('offers')
export class OffersController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(PlatformSettings) private settings: PlatformSettings,
  ) {}
  @Post('validate')
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  async validate(@Req() req: AuthRequest, @Body() body: unknown) {
    const input = z
      .object({
        code: couponCodeSchema,
        slotIds: z.array(z.string().uuid()).min(1).max(15),
        equipmentTotal: z.number().int().min(0).max(10_000_000).default(0),
      })
      .strict()
      .parse(body);
    const slots = await this.db.slot.findMany({
      where: { id: { in: input.slotIds } },
      include: { court: { include: { venue: { select: { id: true, status: true } } } } },
    });
    const venueId = slots[0]?.court.venueId;
    if (
      slots.length !== input.slotIds.length ||
      !venueId ||
      slots.some((s) => s.court.venueId !== venueId || s.court.venue.status !== 'APPROVED')
    )
      throw new ConflictException('Choose available slots at one venue first.');
    const courtTotal = slots.reduce((sum, s) => sum + s.price, 0);
    const commissionBps = await this.settings.commissionBps();
    const result = await this.db.$transaction((tx) =>
      applyOffer(
        tx,
        {
          code: input.code,
          userId: req.user.id,
          venueId,
          sportIds: [...new Set(slots.map((s) => s.court.sportId))],
          courtTotal,
          equipmentTotal: input.equipmentTotal,
          commissionBps,
          advanceBps: Number(process.env.ADVANCE_BPS),
        },
        false,
      ),
    );
    return ok({
      code: result.offer.code,
      name: result.offer.name,
      discount: result.discount,
      total: result.amounts.total,
      advance: result.amounts.advance,
      remaining: result.amounts.remaining,
    });
  }
}
