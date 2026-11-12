import { Controller, Get, Inject, Injectable, Query, Req } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Database, ok } from '../core';
import { AdminController, Allow, type AdminRequest } from './guard';
import { dateRange } from './operations';
import { PlatformSettings } from './settings';

const PAID = ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'] as const;
const CANCELLED = ['CANCELLED', 'REFUND_PENDING', 'REFUNDED'] as const;
type DayRow = { day: Date; value: bigint | number | null };
const NEPAL_DAY = (column: string) =>
  Prisma.raw(`(("${column}" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kathmandu')::date`);

@Injectable()
export class OverviewService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(PlatformSettings) private settings: PlatformSettings,
  ) {}

  private async series(sql: Prisma.Sql) {
    const rows = await this.db.$queryRaw<DayRow[]>(sql);
    return new Map(rows.map((r) => [r.day.toISOString().slice(0, 10), Number(r.value ?? 0)]));
  }
  /** Daily series in Nepal time; missing days are explicit zeros so charts never interpolate. */
  async trends(from: Date, end: Date) {
    const [bookings, paid, gmv, commission, users, venues] = await Promise.all([
      this.series(
        Prisma.sql`SELECT ${NEPAL_DAY('createdAt')} AS day, COUNT(*) AS value FROM "Booking" WHERE "createdAt" >= ${from} AND "createdAt" < ${end} GROUP BY 1`,
      ),
      this.series(
        Prisma.sql`SELECT ${NEPAL_DAY('confirmedAt')} AS day, COUNT(*) AS value FROM "Booking" WHERE "confirmedAt" >= ${from} AND "confirmedAt" < ${end} AND "status" IN ('CONFIRMED','CHECKED_IN','COMPLETED') GROUP BY 1`,
      ),
      this.series(
        Prisma.sql`SELECT ${NEPAL_DAY('confirmedAt')} AS day, SUM("total") AS value FROM "Booking" WHERE "confirmedAt" >= ${from} AND "confirmedAt" < ${end} AND "status" IN ('CONFIRMED','CHECKED_IN','COMPLETED') GROUP BY 1`,
      ),
      this.series(
        Prisma.sql`SELECT ${NEPAL_DAY('createdAt')} AS day, SUM("amount") AS value FROM "CommissionEntry" WHERE "createdAt" >= ${from} AND "createdAt" < ${end} GROUP BY 1`,
      ),
      this.series(
        Prisma.sql`SELECT ${NEPAL_DAY('createdAt')} AS day, COUNT(*) AS value FROM "User" WHERE "createdAt" >= ${from} AND "createdAt" < ${end} GROUP BY 1`,
      ),
      this.series(
        Prisma.sql`SELECT ${NEPAL_DAY('createdAt')} AS day, COUNT(*) AS value FROM "Venue" WHERE "createdAt" >= ${from} AND "createdAt" < ${end} GROUP BY 1`,
      ),
    ]);
    const days: string[] = [];
    const format = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' });
    for (let t = from.getTime(); t < end.getTime(); t += 86400000) {
      const day = format.format(new Date(t));
      if (days.at(-1) !== day) days.push(day);
    }
    return days.map((date) => ({
      date,
      bookings: bookings.get(date) ?? 0,
      paidBookings: paid.get(date) ?? 0,
      gmv: gmv.get(date) ?? 0,
      commission: commission.get(date) ?? 0,
      newUsers: users.get(date) ?? 0,
      newVenues: venues.get(date) ?? 0,
    }));
  }

  private async period(from: Date, end: Date) {
    const created = { createdAt: { gte: from, lt: end } };
    const confirmed = { confirmedAt: { gte: from, lt: end }, status: { in: [...PAID] } };
    const [
      bookings,
      paid,
      completed,
      cancelled,
      expired,
      gmv,
      commission,
      online,
      refunds,
      abandoned,
      redemptions,
      newUsers,
    ] = await Promise.all([
      this.db.booking.count({ where: created }),
      this.db.booking.count({ where: confirmed }),
      this.db.booking.count({ where: { ...created, status: { in: ['CHECKED_IN', 'COMPLETED'] } } }),
      this.db.booking.count({ where: { ...created, status: { in: [...CANCELLED] } } }),
      this.db.booking.count({ where: { ...created, status: 'EXPIRED' } }),
      this.db.booking.aggregate({ where: confirmed, _sum: { total: true } }),
      this.db.commissionEntry.aggregate({ where: created, _sum: { amount: true } }),
      this.db.payment.aggregate({
        where: {
          status: 'VERIFIED',
          provider: { not: 'cash' },
          verifiedAt: { gte: from, lt: end },
        },
        _sum: { amount: true },
      }),
      this.db.refundRequest.aggregate({
        where: { status: 'COMPLETED', completedAt: { gte: from, lt: end } },
        _sum: { amount: true },
      }),
      this.db.payment.count({
        where: { ...created, status: 'PENDING', booking: { status: 'EXPIRED' } },
      }),
      this.db.offerRedemption.aggregate({
        where: { ...created, booking: { status: { in: [...PAID] } } },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      this.db.user.count({ where: { ...created, role: 'PLAYER' } }),
    ]);
    // Cancellation rate counts reservations that were actually made (expired holds excluded).
    const decided = bookings - expired;
    return {
      bookings,
      paidBookings: paid,
      completedBookings: completed,
      cancelledBookings: cancelled,
      cancellationRate: decided > 0 ? cancelled / decided : null,
      gmv: gmv._sum.total ?? 0,
      commission: commission._sum.amount ?? 0,
      collectedOnline: online._sum.amount ?? 0,
      refunds: refunds._sum.amount ?? 0,
      abandonedPayments: abandoned,
      offerRedemptions: redemptions._count._all,
      offerDiscounts: redemptions._sum.amount ?? 0,
      newCustomers: newUsers,
    };
  }

  private activeUsers(since: Date) {
    return this.db.$queryRaw<
      { n: bigint }[]
    >`SELECT COUNT(DISTINCT "userId") AS n FROM "Session" WHERE "createdAt" >= ${since}`.then((r) =>
      Number(r[0]?.n ?? 0),
    );
  }

  async overview(admin: AdminRequest['admin'], from: Date, end: Date) {
    const can = (p: string) => admin.permissions.includes(p as never);
    const length = end.getTime() - from.getTime();
    const now = Date.now();
    const [
      current,
      previous,
      trends,
      totals,
      statuses,
      topVenues,
      dau,
      wau,
      mau,
      campaigns,
      alerts,
    ] = await Promise.all([
      this.period(from, end),
      this.period(new Date(from.getTime() - length), from),
      this.trends(from, end),
      Promise.all([
        this.db.user.count({ where: { role: 'PLAYER' } }),
        this.db.venue.count(),
        this.db.venue.count({ where: { status: 'APPROVED' } }),
        this.db.venue.count({ where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } } }),
        this.db.booking.count(),
        this.db.booking.count({ where: { status: { in: ['CHECKED_IN', 'COMPLETED'] } } }),
      ]),
      this.db.booking.groupBy({
        by: ['status'],
        where: { createdAt: { gte: from, lt: end } },
        _count: { _all: true },
      }),
      this.db.booking.groupBy({
        by: ['venueId'],
        where: { confirmedAt: { gte: from, lt: end }, status: { in: [...PAID] } },
        _sum: { total: true },
        _count: { _all: true },
        orderBy: { _sum: { total: 'desc' } },
        take: 8,
      }),
      this.activeUsers(new Date(now - 86400000)),
      this.activeUsers(new Date(now - 7 * 86400000)),
      this.activeUsers(new Date(now - 30 * 86400000)),
      this.campaignPerformance(from, end),
      this.alerts(),
    ]);
    const venueNames = new Map(
      (
        await this.db.venue.findMany({
          where: { id: { in: topVenues.map((v) => v.venueId) } },
          select: { id: true, name: true },
        })
      ).map((v) => [v.id, v.name]),
    );
    const [customers, venues, approvedVenues, pendingVenues, allBookings, completedBookings] =
      totals;
    const finance = can('finance.view');
    const strip = <T extends Record<string, unknown>>(p: T) =>
      finance
        ? p
        : { ...p, commission: null, collectedOnline: null, refunds: null, offerDiscounts: null };
    return {
      range: { from: from.toISOString(), to: end.toISOString() },
      totals: {
        customers,
        venues,
        approvedVenues,
        pendingVenues,
        bookings: allBookings,
        completedBookings,
      },
      // Sessions rotate on token refresh, so distinct session owners approximate active users.
      activeUsers: { daily: dau, weekly: wau, monthly: mau },
      current: strip(current),
      previous: strip(previous),
      trends: finance ? trends : trends.map((t) => ({ ...t, commission: null })),
      statuses: statuses.map((s) => ({ status: s.status, count: s._count._all })),
      topVenues: topVenues.map((v) => ({
        venueId: v.venueId,
        name: venueNames.get(v.venueId) ?? v.venueId,
        gmv: v._sum.total ?? 0,
        bookings: v._count._all,
      })),
      campaigns: can('campaigns.create') ? campaigns : null,
      pending: await this.pending(can),
      alerts,
      recentActivity: can('audit_logs.view')
        ? await this.db.auditEvent.findMany({
            orderBy: { createdAt: 'desc' },
            take: 12,
            select: {
              id: true,
              actorType: true,
              actorId: true,
              action: true,
              entityType: true,
              entityId: true,
              createdAt: true,
            },
          })
        : null,
      financeVisible: finance,
    };
  }

  private async campaignPerformance(from: Date, end: Date) {
    const where = { campaignId: { not: null }, createdAt: { gte: from, lt: end } };
    const [sent, recipients, outcomes] = await Promise.all([
      this.db.notificationCampaign.count({
        where: { status: 'SENT', completedAt: { gte: from, lt: end } },
      }),
      this.db.notification.count({ where }),
      this.db.pushOutbox.groupBy({
        by: ['status'],
        where: { notification: where },
        _count: { _all: true },
      }),
    ]);
    return {
      sent,
      recipients,
      outcomes: Object.fromEntries(outcomes.map((o) => [o.status, o._count._all])),
    };
  }

  private async pending(can: (p: string) => boolean) {
    const [venues, refunds, awaitingRefund, campaigns] = await Promise.all([
      can('venues.view')
        ? this.db.venue.findMany({
            where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
            select: { id: true, name: true, city: true, status: true, submittedAt: true },
            orderBy: { submittedAt: 'asc' },
            take: 6,
          })
        : null,
      can('refunds.review')
        ? this.db.refundRequest.count({ where: { status: { in: ['REQUESTED', 'APPROVED'] } } })
        : null,
      can('refunds.review')
        ? this.db.booking.count({
            where: { status: 'REFUND_PENDING', refundRequests: { none: {} } },
          })
        : null,
      can('campaigns.publish')
        ? this.db.notificationCampaign.findMany({
            where: { status: 'PENDING_APPROVAL' },
            select: { id: true, name: true, audienceSize: true, createdAt: true },
            take: 6,
          })
        : null,
    ]);
    return { venues, refunds, awaitingRefund, campaigns };
  }

  /** Operational alerts derived from live state; each one links to where it can be resolved. */
  async alerts() {
    const out: { level: 'critical' | 'warning' | 'info'; message: string; href: string }[] = [];
    const [paused, maintenance, backlog, oldest, stuck] = await Promise.all([
      this.settings.get('bookingsPaused'),
      this.settings.get('maintenance'),
      this.db.pushOutbox.count({ where: { status: { in: ['PENDING', 'PROCESSING'] } } }),
      this.db.pushOutbox.findFirst({
        where: { status: 'PENDING' },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
      this.db.booking.count({
        where: {
          status: 'PAYMENT_PENDING',
          expiresAt: { lte: new Date() },
          payment: { status: 'PENDING' },
        },
      }),
    ]);
    if (paused.enabled)
      out.push({ level: 'critical', message: 'New bookings are paused.', href: '/settings' });
    if (maintenance.enabled)
      out.push({
        level: 'warning',
        message: 'Maintenance notice is showing in the apps.',
        href: '/settings',
      });
    if (process.env.FCM_ENABLED !== 'true')
      out.push({
        level: 'warning',
        message: `Push delivery is disabled on this server${backlog ? ` (${backlog} queued)` : ''}.`,
        href: '/system',
      });
    else if (oldest && Date.now() - oldest.createdAt.getTime() > 15 * 60000)
      out.push({
        level: 'warning',
        message: `${backlog} push notifications are waiting longer than 15 minutes.`,
        href: '/system',
      });
    if (process.env.SMS_MODE !== 'nestsms')
      out.push({
        level: 'warning',
        message: 'SMS (OTP) is not using NestSMS on this server.',
        href: '/system',
      });
    if (process.env.PAYMENT_MODE !== 'esewa')
      out.push({
        level: 'info',
        message: 'Payments run in development simulation mode.',
        href: '/system',
      });
    if (stuck)
      out.push({
        level: 'info',
        message: `${stuck} unpaid holds are waiting to expire.`,
        href: '/bookings?status=PAYMENT_PENDING',
      });
    return out;
  }
}

@AdminController('Overview')
@Controller('admin/overview')
export class OverviewController {
  constructor(@Inject(OverviewService) private overview: OverviewService) {}
  @Allow('overview.view') @Get() async get(@Req() req: AdminRequest, @Query() query: unknown) {
    const { from, end } = dateRange(
      z.object({ from: z.string().optional(), to: z.string().optional() }).parse(query),
    );
    return ok(await this.overview.overview(req.admin, from, end));
  }
}
