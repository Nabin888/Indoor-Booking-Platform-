import {
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  Param,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { dateAfter, type Venue } from '@kheldim/domain';
import { Database, ok } from './core';
import { Public } from './auth';
import { AvailabilityFeed } from './realtime';
/** Releases unpaid holds past their deadline. Returns the venues whose hours were freed. */
export async function expireHolds(db: Database) {
  return db.$transaction(async (tx) => {
    const due = { status: 'PAYMENT_PENDING' as const, expiresAt: { lte: new Date() } };
    const freed = await tx.booking.findMany({
      where: due,
      select: { venueId: true },
      distinct: ['venueId'],
    });
    await tx.booking.updateMany({ where: due, data: { status: 'EXPIRED', slotId: null } });
    await tx.bookingHour.updateMany({
      where: {
        slotId: { not: null },
        booking: { status: { in: ['EXPIRED', 'CANCELLED', 'REFUND_PENDING', 'REFUNDED'] } },
      },
      data: { slotId: null },
    });
    return freed.map((b) => b.venueId);
  });
}
@Injectable()
export class CatalogService {
  constructor(
    @Inject(Database) private db: Database,
    // Optional so isolated tests can build the service; the app module always provides it.
    @Optional() @Inject(AvailabilityFeed) private feed?: AvailabilityFeed,
  ) {}
  async venues(search?: string, sportId?: string, ownerId?: string): Promise<Venue[]> {
    const rows = await this.db.venue.findMany({
      where: {
        // Owners see their own venues in any state; the public sees approved venues only.
        ...(ownerId ? { ownerId } : { status: 'APPROVED' }),
        ...(search
          ? {
              OR: ['name', 'location', 'city'].map((field) => ({
                [field]: { contains: search, mode: 'insensitive' as const },
              })),
            }
          : {}),
        ...(sportId ? { courts: { some: { sportId, active: true } } } : {}),
      },
      include: { courts: { where: { active: true } }, equipment: true },
      take: 100,
    });
    return rows.map(
      ({
        application: _application,
        statusReason: _reason,
        submittedAt: _submitted,
        reviewedAt: _reviewed,
        ...v
      }) => ({
        ...v,
        distance: 0,
        startingPrice: v.courts.length ? Math.min(...v.courts.map((c) => c.basePrice)) : 0,
      }),
    );
  }
  async venue(id: string) {
    const all = await this.venues();
    const venue = all.find((v) => v.id === id);
    if (!venue) throw new NotFoundException('Venue not found');
    return venue;
  }
  async expire() {
    this.feed?.announce(...(await expireHolds(this.db)));
  }
  async availability(id: string, courtId: string, date: string) {
    await this.expire();
    const court = await this.db.court.findFirst({
      where: { id: courtId, venueId: id, active: true, venue: { status: 'APPROVED' } },
    });
    if (!court) throw new NotFoundException('Court not found');
    const start = new Date(`${date}T00:00:00+05:45`);
    const end = new Date(start.getTime() + 86400000);
    return (
      await this.db.slot.findMany({
        where: { courtId, startsAt: { gte: start, lt: end } },
        include: { booking: { select: { id: true } }, reservation: { select: { id: true } } },
        orderBy: { startsAt: 'asc' },
      })
    ).map((s) => ({
      id: s.id,
      courtId,
      startsAt: s.startsAt.toISOString(),
      endsAt: s.endsAt.toISOString(),
      price: s.price,
      available: !s.blocked && !s.booking && !s.reservation && s.startsAt > new Date(),
    }));
  }
}
@ApiTags('Catalog')
@Public()
@Controller()
export class CatalogController {
  constructor(
    @Inject(CatalogService) private catalog: CatalogService,
    @Inject(Database) private db: Database,
  ) {}
  @Get('sports') sports() {
    return this.db.sport.findMany().then(ok);
  }
  @Get('products') products() {
    return this.db.product.findMany({ take: 100 }).then(ok);
  }
  @Get('venues') venues(@Query() query: unknown) {
    const q = z
      .object({ q: z.string().max(100).optional(), sportId: z.string().max(50).optional() })
      .parse(query);
    return this.catalog.venues(q.q, q.sportId).then(ok);
  }
  @Get('venues/:id') venue(@Param('id') id: string) {
    return this.catalog.venue(id).then(ok);
  }
  @Get('venues/:id/availability') availability(@Param('id') id: string, @Query() query: unknown) {
    const q = z
      .object({
        courtId: z.string().min(1).max(100),
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .refine(
            (d) => d >= dateAfter(0) && d <= dateAfter(14),
            'Choose a date within the next 14 days',
          ),
      })
      .parse(query);
    return this.catalog.availability(id, q.courtId, q.date).then(ok);
  }
}
