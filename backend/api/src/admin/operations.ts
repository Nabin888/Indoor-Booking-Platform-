import {
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { z } from 'zod';
import { Database, ok } from '../core';
import { PaymentService } from '../payments';
import { enqueuePush } from '../push-events';
import { audit } from './audit';
import { AdminController, Allow, StepUp, type AdminRequest } from './guard';

const PAID = ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'] as const;
const reason = z.string().trim().min(3).max(500);
const page = {
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(25),
};
/** Inclusive Nepal calendar dates → UTC instants. Defaults to the last 30 days. */
export function dateRange(query: { from?: string; to?: string }) {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const to = query.to && day.test(query.to) ? new Date(`${query.to}T00:00:00+05:45`) : null;
  const end = to ? new Date(to.getTime() + 86400000) : new Date();
  const from =
    query.from && day.test(query.from)
      ? new Date(`${query.from}T00:00:00+05:45`)
      : new Date(end.getTime() - 30 * 86400000);
  if (from >= end || end.getTime() - from.getTime() > 400 * 86400000)
    throw new ConflictException('Choose a date range of up to 400 days.');
  return { from, end };
}
/** Spreadsheet-safe CSV: quoted cells, and formula prefixes neutralized. */
export function csv(rows: (string | number | null)[][]) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          let text = cell === null ? '' : String(cell);
          if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
          return `"${text.replace(/"/g, '""')}"`;
        })
        .join(','),
    )
    .join('\r\n');
}
const rupees = (paisa: number) => (paisa / 100).toFixed(2);

@Injectable()
export class RefundService {
  constructor(@Inject(Database) private db: Database) {}
  /** Money that came in online for this booking and has not been refunded yet. */
  private async refundable(tx: Prisma.TransactionClient, bookingId: string) {
    const payment = await tx.payment.findUnique({ where: { bookingId } });
    if (!payment || payment.status !== 'VERIFIED' || payment.provider === 'cash') return 0;
    const done = await tx.refundRequest.aggregate({
      where: { bookingId, status: 'COMPLETED' },
      _sum: { amount: true },
    });
    return payment.amount - (done._sum.amount ?? 0);
  }
  async request(
    admin: AdminRequest['admin'],
    input: { bookingId: string; amount: number; reason: string },
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${input.bookingId}::uuid FOR UPDATE`;
      const booking = await tx.booking.findUnique({ where: { id: input.bookingId } });
      if (!booking) throw new NotFoundException('Booking not found');
      if (
        !['REFUND_PENDING', 'CANCELLED', 'CONFIRMED', 'COMPLETED', 'CHECKED_IN'].includes(
          booking.status,
        )
      )
        throw new ConflictException('This booking has no payment that can be refunded.');
      if (
        await tx.refundRequest.count({
          where: { bookingId: booking.id, status: { in: ['REQUESTED', 'APPROVED'] } },
        })
      )
        throw new ConflictException('This booking already has an open refund request.');
      const limit = await this.refundable(tx, booking.id);
      if (input.amount > limit)
        throw new ConflictException(
          limit
            ? `At most NPR ${rupees(limit)} was paid online and can be refunded.`
            : 'No verified online payment is refundable.',
        );
      const refund = await tx.refundRequest.create({
        data: {
          bookingId: booking.id,
          amount: input.amount,
          reason: input.reason,
          requestedById: admin.id,
        },
      });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action: 'refund.requested',
        entityType: 'RefundRequest',
        entityId: refund.id,
        after: { bookingId: booking.id, amount: input.amount },
        reason: input.reason,
        requestId: admin.requestId,
      });
      return refund;
    });
  }
  private async decide(
    admin: AdminRequest['admin'],
    id: string,
    from: string,
    action: string,
    apply: (
      tx: Prisma.TransactionClient,
      refund: Prisma.RefundRequestGetPayload<{ include: { booking: true } }>,
    ) => Promise<Prisma.RefundRequestUpdateInput>,
    note?: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "RefundRequest" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const refund = await tx.refundRequest.findUnique({
        where: { id },
        include: { booking: true },
      });
      if (!refund) throw new NotFoundException('Refund request not found');
      if (refund.status !== from)
        throw new ConflictException(`This refund is already ${refund.status.toLowerCase()}.`);
      const data = await apply(tx, refund);
      const updated = await tx.refundRequest.update({ where: { id }, data });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action,
        entityType: 'RefundRequest',
        entityId: id,
        before: { status: refund.status },
        after: {
          status: updated.status,
          amount: refund.amount,
          providerReference: updated.providerReference,
        },
        reason: note,
        requestId: admin.requestId,
      });
      return updated;
    });
  }
  approve(admin: AdminRequest['admin'], id: string, note?: string) {
    return this.decide(
      admin,
      id,
      'REQUESTED',
      'refund.approved',
      async (_tx, refund) => {
        // Two-person rule; also enforced by a database constraint.
        if (refund.requestedById === admin.id)
          throw new ConflictException(
            'A different staff member must approve a refund you requested.',
          );
        return {
          status: 'APPROVED',
          reviewedById: admin.id,
          reviewedAt: new Date(),
          reviewNote: note ?? null,
        };
      },
      note,
    );
  }
  reject(admin: AdminRequest['admin'], id: string, note: string) {
    return this.decide(
      admin,
      id,
      'REQUESTED',
      'refund.rejected',
      async (_tx, refund) => {
        if (refund.requestedById === admin.id)
          throw new ConflictException(
            'A different staff member must review a refund you requested.',
          );
        return {
          status: 'REJECTED',
          reviewedById: admin.id,
          reviewedAt: new Date(),
          reviewNote: note,
        };
      },
      note,
    );
  }
  /** Records a refund already made in the provider's merchant portal; it never moves money itself. */
  complete(admin: AdminRequest['admin'], id: string, providerReference: string) {
    return this.decide(admin, id, 'APPROVED', 'refund.completed', async (tx, refund) => {
      if (refund.amount > (await this.refundable(tx, refund.bookingId)))
        throw new ConflictException('This would refund more than was paid online.');
      if (refund.booking.status === 'REFUND_PENDING')
        await tx.booking.update({ where: { id: refund.bookingId }, data: { status: 'REFUNDED' } });
      await enqueuePush(tx, {
        userId: refund.booking.userId,
        reference: `refund:${refund.id}`,
        type: 'booking_cancelled',
        targetId: refund.bookingId,
        title: 'Refund processed',
        body: 'Your refund has been sent to your eSewa account. Open Kheldim for details.',
      });
      return {
        status: 'COMPLETED',
        providerReference,
        completedById: admin.id,
        completedAt: new Date(),
      };
    });
  }
}

@AdminController('Customers')
@Controller('admin/users')
export class AdminUsersController {
  constructor(@Inject(Database) private db: Database) {}
  @Allow('users.view') @Get() async list(@Query() query: unknown) {
    const q = z
      .object({
        q: z.string().trim().max(80).optional(),
        status: z.enum(['active', 'suspended']).optional(),
        role: z.enum(['PLAYER', 'VENUE_OWNER']).optional(),
        ...page,
      })
      .parse(query);
    const where: Prisma.UserWhereInput = {
      ...(q.q
        ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { phone: { contains: q.q } }] }
        : {}),
      ...(q.status === 'suspended'
        ? { suspendedAt: { not: null } }
        : q.status === 'active'
          ? { suspendedAt: null }
          : {}),
      ...(q.role ? { role: q.role } : {}),
    };
    const [total, rows] = await Promise.all([
      this.db.user.count({ where }),
      this.db.user.findMany({
        where,
        include: {
          _count: { select: { bookings: true, venues: true } },
          sessions: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    return ok({
      total,
      page: q.page,
      pageSize: q.pageSize,
      rows: rows.map((u) => ({
        id: u.id,
        name: u.name,
        phone: u.phone,
        role: u.role,
        createdAt: u.createdAt.toISOString(),
        suspendedAt: u.suspendedAt?.toISOString() ?? null,
        bookings: u._count.bookings,
        venues: u._count.venues,
        lastActiveAt: u.sessions[0]?.createdAt.toISOString() ?? null,
      })),
    });
  }
  @Allow('users.view') @Get(':id') async detail(@Param('id') id: string) {
    const user = await this.db.user.findUnique({
      where: { id: z.string().uuid().parse(id) },
      include: {
        bookings: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: { venue: { select: { name: true } } },
        },
        venues: { select: { id: true, name: true, status: true } },
        memberships: { include: { team: { select: { id: true, name: true, sportId: true } } } },
        _count: { select: { pushDevices: { where: { active: true } } } },
      },
    });
    if (!user) throw new NotFoundException('Customer not found');
    return ok({
      id: user.id,
      name: user.name,
      phone: user.phone,
      role: user.role,
      createdAt: user.createdAt,
      phoneVerifiedAt: user.phoneVerifiedAt,
      suspendedAt: user.suspendedAt,
      suspensionReason: user.suspensionReason,
      marketingPushOptOut: user.marketingPushOptOut,
      activePushDevices: user._count.pushDevices,
      venues: user.venues,
      teams: user.memberships.map((m) => ({ ...m.team, captain: m.captain })),
      bookings: user.bookings.map((b) => ({
        id: b.id,
        code: b.code,
        venueName: b.venue.name,
        startsAt: b.startsAt,
        status: b.status,
        total: b.total,
      })),
    });
  }
  private async setSuspended(
    admin: AdminRequest['admin'],
    id: string,
    suspend: boolean,
    why: string,
  ) {
    return this.db.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id } });
      if (!user) throw new NotFoundException('Customer not found');
      if (!!user.suspendedAt === suspend)
        throw new ConflictException(suspend ? 'Already suspended.' : 'This account is active.');
      const updated = await tx.user.update({
        where: { id },
        data: suspend
          ? { suspendedAt: new Date(), suspensionReason: why }
          : { suspendedAt: null, suspensionReason: null },
      });
      if (suspend) {
        await tx.session.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.pushDevice.updateMany({ where: { userId: id }, data: { active: false } });
      }
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action: suspend ? 'user.suspended' : 'user.reactivated',
        entityType: 'User',
        entityId: id,
        reason: why,
        requestId: admin.requestId,
      });
      return { id: updated.id, suspendedAt: updated.suspendedAt };
    });
  }
  @Allow('users.manage') @StepUp() @Post(':id/suspend') suspend(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.setSuspended(
      req.admin,
      z.string().uuid().parse(id),
      true,
      z.object({ reason }).strict().parse(body).reason,
    ).then(ok);
  }
  @Allow('users.manage') @StepUp() @Post(':id/reactivate') reactivate(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.setSuspended(
      req.admin,
      z.string().uuid().parse(id),
      false,
      z.object({ reason }).strict().parse(body).reason,
    ).then(ok);
  }
}

@AdminController('Teams')
@Controller('admin/teams')
export class AdminTeamsController {
  constructor(@Inject(Database) private db: Database) {}
  @Allow('teams.view') @Get() async list(@Query() query: unknown) {
    const q = z.object({ q: z.string().trim().max(80).optional(), ...page }).parse(query);
    const where: Prisma.TeamWhereInput = q.q
      ? { name: { contains: q.q, mode: 'insensitive' } }
      : {};
    const [total, rows] = await Promise.all([
      this.db.team.count({ where }),
      this.db.team.findMany({
        where,
        include: {
          _count: { select: { members: true, messages: true } },
          members: {
            where: { captain: true },
            include: { user: { select: { name: true } } },
            take: 1,
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    return ok({
      total,
      page: q.page,
      pageSize: q.pageSize,
      rows: rows.map((t) => ({
        id: t.id,
        name: t.name,
        sportId: t.sportId,
        createdAt: t.createdAt,
        members: t._count.members,
        messages: t._count.messages,
        captain: t.members[0]?.user.name ?? null,
      })),
    });
  }
}

@AdminController('Bookings')
@Controller('admin/bookings')
export class AdminBookingsController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(PaymentService) private payments: PaymentService,
  ) {}
  @Allow('bookings.view') @Get() async list(@Query() query: unknown) {
    const q = z
      .object({
        q: z.string().trim().max(80).optional(),
        status: z
          .enum([
            'PAYMENT_PENDING',
            'CONFIRMED',
            'CHECKED_IN',
            'COMPLETED',
            'CANCELLED',
            'EXPIRED',
            'REFUND_PENDING',
            'REFUNDED',
          ])
          .optional(),
        venueId: z.string().max(120).optional(),
        from: z.string().optional(),
        to: z.string().optional(),
        ...page,
      })
      .parse(query);
    const range = q.from || q.to ? dateRange(q) : null;
    const where: Prisma.BookingWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.venueId ? { venueId: q.venueId } : {}),
      ...(range ? { startsAt: { gte: range.from, lt: range.end } } : {}),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q.toUpperCase() } },
              { user: { phone: { contains: q.q } } },
              { user: { name: { contains: q.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.db.booking.count({ where }),
      this.db.booking.findMany({
        where,
        include: {
          venue: { select: { name: true } },
          user: { select: { name: true, phone: true } },
          payment: { select: { provider: true, status: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    return ok({
      total,
      page: q.page,
      pageSize: q.pageSize,
      rows: rows.map((b) => ({
        id: b.id,
        code: b.code,
        status: b.status,
        venueName: b.venue.name,
        courtName: b.courtName,
        customerName: b.user.name,
        customerPhone: b.user.phone,
        startsAt: b.startsAt,
        createdAt: b.createdAt,
        total: b.total,
        advance: b.advance,
        discount: b.discount,
        paymentProvider: b.payment?.provider ?? null,
        paymentStatus: b.payment?.status ?? null,
      })),
    });
  }
  @Allow('bookings.view') @Get(':id') async detail(@Param('id') id: string) {
    const booking = await this.db.booking.findUnique({
      where: { id: z.string().uuid().parse(id) },
      include: {
        venue: { select: { id: true, name: true, city: true, ownerId: true } },
        user: { select: { id: true, name: true, phone: true } },
        hours: { orderBy: { startsAt: 'asc' } },
        equipment: { include: { equipment: { select: { name: true } } } },
        payment: true,
        ledger: true,
        offer: { select: { code: true, name: true } },
        refundRequests: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    const history = await this.db.auditEvent.findMany({
      where: { entityId: booking.id },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    const { qrHash: _qr, requestHash: _request, idempotencyKey: _key, ...safe } = booking;
    return ok({
      ...safe,
      payment: booking.payment && {
        provider: booking.payment.provider,
        status: booking.payment.status,
        amount: booking.payment.amount,
        transactionUuid: booking.payment.transactionUuid,
        providerReference: booking.payment.providerReference,
        verifiedAt: booking.payment.verifiedAt,
        createdAt: booking.payment.createdAt,
      },
      history,
    });
  }
  /** Asks eSewa again. The booking is confirmed only if eSewa reports the payment complete. */
  @Allow('bookings.manage') @Post(':id/reverify') async reverify(
    @Req() req: AdminRequest,
    @Param('id') id: string,
  ) {
    const bookingId = z.string().uuid().parse(id);
    const booking = await this.db.booking.findUnique({
      where: { id: bookingId },
      include: { payment: true },
    });
    if (!booking?.payment) throw new NotFoundException('This booking has no payment to verify.');
    if (booking.payment.status === 'VERIFIED')
      throw new ConflictException('This payment is already verified.');
    if (
      !['esewa', 'esewa-sdk'].includes(booking.payment.provider) ||
      process.env.PAYMENT_MODE !== 'esewa'
    )
      throw new ConflictException(
        'Provider verification is only available for live eSewa payments.',
      );
    let outcome = 'verified';
    try {
      await this.payments.verify(bookingId, booking.userId);
    } catch (error) {
      outcome = error instanceof Error ? error.message.slice(0, 200) : 'Verification failed';
    }
    await this.db.$transaction((tx) =>
      audit(tx, {
        actorType: 'admin',
        actorId: req.admin.id,
        action: 'payment.reverification_requested',
        entityType: 'Booking',
        entityId: bookingId,
        after: { outcome },
        requestId: req.admin.requestId,
      }),
    );
    const after = await this.db.payment.findUnique({ where: { bookingId } });
    return ok({ outcome, paymentStatus: after?.status ?? null });
  }
}

@AdminController('Refunds')
@Controller('admin/refunds')
export class AdminRefundsController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(RefundService) private refunds: RefundService,
  ) {}
  @Allow('refunds.review') @Get() async list(@Query() query: unknown) {
    const q = z
      .object({ status: z.enum(['REQUESTED', 'APPROVED', 'REJECTED', 'COMPLETED']).optional() })
      .parse(query);
    const [rows, waiting] = await Promise.all([
      this.db.refundRequest.findMany({
        where: q.status ? { status: q.status } : {},
        include: {
          booking: {
            select: {
              code: true,
              status: true,
              venue: { select: { name: true } },
              user: { select: { name: true, phone: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
      // Customer cancellations with a verified payment that nobody has opened a refund for yet.
      this.db.booking.findMany({
        where: { status: 'REFUND_PENDING', refundRequests: { none: {} } },
        include: {
          venue: { select: { name: true } },
          user: { select: { name: true, phone: true } },
          payment: { select: { amount: true, provider: true, status: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 200,
      }),
    ]);
    const staff = await this.db.adminUser.findMany({
      where: {
        id: {
          in: [
            ...new Set(
              rows.flatMap(
                (r) =>
                  [r.requestedById, r.reviewedById, r.completedById].filter(Boolean) as string[],
              ),
            ),
          ],
        },
      },
      select: { id: true, name: true },
    });
    const names = new Map(staff.map((s) => [s.id, s.name]));
    return ok({
      requests: rows.map((r) => ({
        ...r,
        requestedBy: names.get(r.requestedById) ?? 'Staff',
        reviewedBy: r.reviewedById ? (names.get(r.reviewedById) ?? 'Staff') : null,
        completedBy: r.completedById ? (names.get(r.completedById) ?? 'Staff') : null,
      })),
      awaitingRequest: waiting.map((b) => ({
        bookingId: b.id,
        code: b.code,
        venueName: b.venue.name,
        customerName: b.user.name,
        customerPhone: b.user.phone,
        createdAt: b.createdAt,
        paid:
          b.payment?.status === 'VERIFIED' && b.payment.provider !== 'cash' ? b.payment.amount : 0,
      })),
    });
  }
  @Allow('refunds.review') @Post() create(@Req() req: AdminRequest, @Body() body: unknown) {
    const input = z
      .object({ bookingId: z.string().uuid(), amount: z.number().int().positive(), reason })
      .strict()
      .parse(body);
    return this.refunds.request(req.admin, input).then(ok);
  }
  @Allow('refunds.approve') @StepUp() @Post(':id/approve') approve(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({ note: z.string().trim().max(500).optional() })
      .strict()
      .parse(body ?? {});
    return this.refunds.approve(req.admin, z.string().uuid().parse(id), input.note).then(ok);
  }
  @Allow('refunds.approve') @Post(':id/reject') reject(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z.object({ note: reason }).strict().parse(body);
    return this.refunds.reject(req.admin, z.string().uuid().parse(id), input.note).then(ok);
  }
  @Allow('refunds.approve') @StepUp() @Post(':id/complete') complete(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({
        providerReference: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9_-]{4,100}$/, 'Enter the refund transaction reference'),
      })
      .strict()
      .parse(body);
    return this.refunds
      .complete(req.admin, z.string().uuid().parse(id), input.providerReference)
      .then(ok);
  }
}

@Injectable()
export class FinanceService {
  constructor(@Inject(Database) private db: Database) {}
  async summary(from: Date, end: Date) {
    const paid: Prisma.BookingWhereInput = {
      status: { in: [...PAID] },
      confirmedAt: { gte: from, lt: end },
    };
    const [gmv, online, cash, commission, discounts, refunds, refundsOpen] = await Promise.all([
      this.db.booking.aggregate({
        where: paid,
        _sum: { total: true, courtTotal: true, equipmentTotal: true },
        _count: { _all: true },
      }),
      this.db.payment.aggregate({
        where: {
          status: 'VERIFIED',
          provider: { not: 'cash' },
          verifiedAt: { gte: from, lt: end },
        },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      this.db.payment.aggregate({
        where: { status: 'VERIFIED', provider: 'cash', verifiedAt: { gte: from, lt: end } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      this.db.commissionEntry.aggregate({
        where: { createdAt: { gte: from, lt: end } },
        _sum: { amount: true, venueSettlement: true },
      }),
      this.db.booking.groupBy({
        by: ['discountFundedBy'],
        where: { ...paid, discount: { gt: 0 } },
        _sum: { discount: true },
      }),
      this.db.refundRequest.aggregate({
        where: { status: 'COMPLETED', completedAt: { gte: from, lt: end } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      this.db.refundRequest.aggregate({
        where: { status: { in: ['REQUESTED', 'APPROVED'] } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
    ]);
    const funded = Object.fromEntries(
      discounts.map((d) => [d.discountFundedBy ?? 'NONE', d._sum.discount ?? 0]),
    );
    return {
      range: { from: from.toISOString(), to: end.toISOString() },
      bookings: gmv._count._all,
      // Gross booking value, including what customers pay at the venue. Not Kheldim revenue.
      gmv: gmv._sum.total ?? 0,
      // Money that actually reached Kheldim's eSewa merchant account.
      collectedOnline: online._sum.amount ?? 0,
      onlinePayments: online._count._all,
      // Walk-ins recorded by venues. Collected by the venue, not by Kheldim.
      cashRecorded: cash._sum.amount ?? 0,
      // Kheldim's earnings: commission, already net of platform-funded discounts.
      commission: commission._sum.amount ?? 0,
      venueShare: commission._sum.venueSettlement ?? 0,
      platformFundedDiscounts: funded.PLATFORM ?? 0,
      venueFundedDiscounts: funded.VENUE ?? 0,
      refundsCompleted: refunds._sum.amount ?? 0,
      refundsCompletedCount: refunds._count._all,
      refundsOpen: refundsOpen._sum.amount ?? 0,
      refundsOpenCount: refundsOpen._count._all,
    };
  }
  /** Estimated position per venue: Kheldim holds online advances and owes the venue its share of them. */
  async settlements(from: Date, end: Date) {
    const rows = await this.db.booking.findMany({
      where: { status: { in: [...PAID] }, confirmedAt: { gte: from, lt: end } },
      select: {
        venueId: true,
        total: true,
        advance: true,
        remaining: true,
        commission: true,
        venue: { select: { name: true, city: true } },
        payment: { select: { provider: true } },
      },
    });
    const venues = new Map<
      string,
      {
        venueId: string;
        name: string;
        city: string;
        bookings: number;
        gmv: number;
        collectedOnline: number;
        collectedAtVenue: number;
        commission: number;
      }
    >();
    for (const b of rows) {
      const v = venues.get(b.venueId) ?? {
        venueId: b.venueId,
        name: b.venue.name,
        city: b.venue.city,
        bookings: 0,
        gmv: 0,
        collectedOnline: 0,
        collectedAtVenue: 0,
        commission: 0,
      };
      const online = b.payment?.provider === 'cash' ? 0 : b.advance;
      v.bookings++;
      v.gmv += b.total;
      v.collectedOnline += online;
      v.collectedAtVenue += b.total - online;
      v.commission += b.commission;
      venues.set(b.venueId, v);
    }
    return [...venues.values()]
      .map((v) => ({
        ...v,
        venueShare: v.gmv - v.commission,
        payableToVenue: v.collectedOnline - v.commission,
      }))
      .sort((a, b) => b.gmv - a.gmv);
  }
}

@AdminController('Finance')
@Controller('admin/finance')
export class AdminFinanceController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(FinanceService) private finance: FinanceService,
  ) {}
  @Allow('finance.view') @Get('summary') async summary(@Query() query: unknown) {
    const { from, end } = dateRange(
      z.object({ from: z.string().optional(), to: z.string().optional() }).parse(query),
    );
    return ok(await this.finance.summary(from, end));
  }
  @Allow('finance.view') @Get('settlements') async settlements(@Query() query: unknown) {
    const { from, end } = dateRange(
      z.object({ from: z.string().optional(), to: z.string().optional() }).parse(query),
    );
    return ok(await this.finance.settlements(from, end));
  }
  @Allow('finance.view') @Get('payments') async payments(@Query() query: unknown) {
    const q = z
      .object({
        status: z.enum(['PENDING', 'VERIFIED']).optional(),
        provider: z.string().max(20).optional(),
        ...page,
      })
      .parse(query);
    const where: Prisma.PaymentWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.provider ? { provider: q.provider } : {}),
    };
    const [total, rows] = await Promise.all([
      this.db.payment.count({ where }),
      this.db.payment.findMany({
        where,
        include: {
          booking: {
            select: {
              code: true,
              status: true,
              expiresAt: true,
              venue: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    return ok({
      total,
      page: q.page,
      pageSize: q.pageSize,
      rows: rows.map((p) => ({
        id: p.id,
        bookingId: p.bookingId,
        bookingCode: p.booking.code,
        bookingStatus: p.booking.status,
        venueName: p.booking.venue.name,
        provider: p.provider,
        status: p.status,
        // A pending payment on an expired hold was abandoned or failed at the provider.
        outcome:
          p.status === 'VERIFIED'
            ? 'VERIFIED'
            : p.booking.expiresAt <= new Date()
              ? 'ABANDONED'
              : 'IN_PROGRESS',
        amount: p.amount,
        providerReference: p.providerReference,
        createdAt: p.createdAt,
        verifiedAt: p.verifiedAt,
      })),
    });
  }
  @Allow('finance.export') @Get('export') async export(
    @Req() req: AdminRequest,
    @Query() query: unknown,
    @Res() res: Response,
  ) {
    const q = z
      .object({
        type: z.enum(['bookings', 'settlements']),
        from: z.string().optional(),
        to: z.string().optional(),
      })
      .parse(query);
    const { from, end } = dateRange(q);
    let body: string;
    if (q.type === 'settlements') {
      const rows = await this.finance.settlements(from, end);
      body = csv([
        [
          'Venue ID',
          'Venue',
          'City',
          'Bookings',
          'GMV (NPR)',
          'Collected online (NPR)',
          'Collected at venue (NPR)',
          'Commission (NPR)',
          'Venue share (NPR)',
          'Payable to venue (NPR)',
        ],
        ...rows.map((r) => [
          r.venueId,
          r.name,
          r.city,
          r.bookings,
          rupees(r.gmv),
          rupees(r.collectedOnline),
          rupees(r.collectedAtVenue),
          rupees(r.commission),
          rupees(r.venueShare),
          rupees(r.payableToVenue),
        ]),
      ]);
    } else {
      const rows = await this.db.booking.findMany({
        where: {
          status: { in: [...PAID, 'REFUND_PENDING', 'REFUNDED'] },
          confirmedAt: { gte: from, lt: end },
        },
        include: {
          venue: { select: { name: true } },
          payment: { select: { provider: true, providerReference: true } },
        },
        orderBy: { confirmedAt: 'asc' },
        take: 50000,
      });
      body = csv([
        [
          'Booking code',
          'Status',
          'Venue',
          'Starts at',
          'Confirmed at',
          'Total (NPR)',
          'Discount (NPR)',
          'Discount funded by',
          'Advance (NPR)',
          'Remaining (NPR)',
          'Commission (NPR)',
          'Payment provider',
          'Provider reference',
        ],
        ...rows.map((b) => [
          b.code,
          b.status,
          b.venue.name,
          b.startsAt.toISOString(),
          b.confirmedAt?.toISOString() ?? null,
          rupees(b.total),
          rupees(b.discount),
          b.discountFundedBy,
          rupees(b.advance),
          rupees(b.remaining),
          rupees(b.commission),
          b.payment?.provider ?? null,
          b.payment?.providerReference ?? null,
        ]),
      ]);
    }
    await this.db.$transaction((tx) =>
      audit(tx, {
        actorType: 'admin',
        actorId: req.admin.id,
        action: 'finance.exported',
        entityType: 'Export',
        entityId: q.type,
        after: { from: from.toISOString(), to: end.toISOString() },
        requestId: req.admin.requestId,
      }),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="kheldim-${q.type}-${from.toISOString().slice(0, 10)}.csv"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.send(`﻿${body}`);
  }
}
