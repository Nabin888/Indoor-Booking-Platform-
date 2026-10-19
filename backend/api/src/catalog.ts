import {
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { dateAfter, type Venue } from '@kheldim/domain';
import { Database, ok } from './core';
import { Public } from './auth';
export async function expireHolds(db: Database) {
  return db.$transaction(async (tx) => {
    await tx.booking.updateMany({
      where: { status: 'PAYMENT_PENDING', expiresAt: { lte: new Date() } },
      data: { status: 'EXPIRED', slotId: null },
    });
    await tx.bookingHour.updateMany({
      where: {
        slotId: { not: null },
        booking: { status: { in: ['EXPIRED', 'CANCELLED', 'REFUND_PENDING', 'REFUNDED'] } },
      },
      data: { slotId: null },
    });
  });
}
@Injectable()
export class CatalogService {
  constructor(@Inject(Database) private db: Database) {}
  async venues(search?: string, sportId?: string, ownerId?: string): Promise<Venue[]> {
    const rows = await this.db.venue.findMany({
      where: {
        ...(ownerId ? { ownerId } : {}),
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
    return rows.map((v) => ({
      ...v,
      distance: 0,
      startingPrice: Math.min(...v.courts.map((c) => c.basePrice)),
    }));
  }
  async venue(id: string) {
    const all = await this.venues();
    const venue = all.find((v) => v.id === id);
    if (!venue) throw new NotFoundException('Venue not found');
    return venue;
  }
  async expire() {
    await expireHolds(this.db);
  }
  async availability(id: string, courtId: string, date: string) {
    await this.expire();
    const court = await this.db.court.findFirst({
      where: { id: courtId, venueId: id, active: true },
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
