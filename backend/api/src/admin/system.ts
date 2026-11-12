import { Controller, Get, Inject, Query } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type Redis from 'ioredis';
import { z } from 'zod';
import { Database, REDIS, ok } from '../core';
import { sdkVerificationReady } from '../esewa-sdk';
import { AdminController, Allow } from './guard';
import { dateRange } from './operations';

const started = Date.now();
async function timed<T>(work: () => Promise<T>) {
  const at = performance.now();
  try {
    await work();
    return { ok: true, ms: Math.round(performance.now() - at) };
  } catch {
    return { ok: false, ms: Math.round(performance.now() - at) };
  }
}

@AdminController('System')
@Controller('admin/system')
export class SystemController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(REDIS) private redis: Redis,
  ) {}
  /** Configuration status only: which integrations are on, never their values. */
  @Allow('system.health.view') @Get('health') async health() {
    const [database, redis, outbox, oldest, sms, slots, campaigns] = await Promise.all([
      timed(() => this.db.$queryRaw`SELECT 1`),
      timed(() => this.redis.ping()),
      this.db.pushOutbox.groupBy({ by: ['status'], _count: { _all: true } }),
      this.db.pushOutbox.findFirst({
        where: { status: 'PENDING' },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
      this.db.smsDelivery.groupBy({
        by: ['status'],
        where: { createdAt: { gte: new Date(Date.now() - 86400000) } },
        _count: { _all: true },
      }),
      this.db.slot.findFirst({ orderBy: { startsAt: 'desc' }, select: { startsAt: true } }),
      this.db.notificationCampaign.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    const counts = (rows: { status: string; _count: { _all: number } }[]) =>
      Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
    return ok({
      checkedAt: new Date().toISOString(),
      uptimeSeconds: Math.round((Date.now() - started) / 1000),
      environment: process.env.NODE_ENV ?? 'development',
      services: { database, redis },
      integrations: {
        payments: {
          mode: process.env.PAYMENT_MODE ?? 'unset',
          environment:
            process.env.PAYMENT_MODE === 'esewa'
              ? (process.env.ESEWA_ENV ?? 'unset')
              : 'simulation',
          merchantConfigured: !!process.env.ESEWA_PRODUCT_CODE && !!process.env.ESEWA_SECRET,
          nativeVerificationReady: sdkVerificationReady(),
        },
        sms: {
          mode: process.env.SMS_MODE ?? 'development',
          configured: !!process.env.NESTSMS_API_KEY,
          last24h: counts(sms),
        },
        push: {
          enabled: process.env.FCM_ENABLED === 'true',
          projectConfigured: !!process.env.FIREBASE_PROJECT_ID,
          outbox: counts(outbox),
          oldestPendingAt: oldest?.createdAt.toISOString() ?? null,
        },
        campaigns: {
          dispatcher: process.env.CAMPAIGNS_ENABLED !== 'false',
          byStatus: counts(campaigns),
        },
        slotPlanner: {
          enabled: process.env.SLOT_PLANNER_ENABLED !== 'false',
          latestSlot: slots?.startsAt.toISOString() ?? null,
        },
        documents: {
          storage: process.env.UPLOAD_DIR ? 'configured directory' : 'default local directory',
        },
      },
    });
  }
}

@AdminController('Audit')
@Controller('admin/audit')
export class AuditController {
  constructor(@Inject(Database) private db: Database) {}
  @Allow('audit_logs.view') @Get() async list(@Query() query: unknown) {
    const q = z
      .object({
        actorId: z.string().max(80).optional(),
        actorType: z.enum(['admin', 'user', 'system', 'payment-provider']).optional(),
        action: z.string().trim().max(80).optional(),
        entityType: z.string().max(40).optional(),
        entityId: z.string().max(120).optional(),
        from: z.string().optional(),
        to: z.string().optional(),
        page: z.coerce.number().int().min(1).max(10000).default(1),
        pageSize: z.coerce.number().int().min(10).max(100).default(50),
      })
      .parse(query);
    const range = q.from || q.to ? dateRange(q) : null;
    const where: Prisma.AuditEventWhereInput = {
      ...(q.actorId ? { actorId: q.actorId } : {}),
      ...(q.actorType ? { actorType: q.actorType } : {}),
      ...(q.action ? { action: { startsWith: q.action } } : {}),
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(range ? { createdAt: { gte: range.from, lt: range.end } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.db.auditEvent.count({ where }),
      this.db.auditEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    const staff = await this.db.adminUser.findMany({
      where: {
        id: { in: [...new Set(rows.filter((r) => r.actorType === 'admin').map((r) => r.actorId))] },
      },
      select: { id: true, name: true, email: true },
    });
    const names = new Map(staff.map((s) => [s.id, s]));
    return ok({
      total,
      page: q.page,
      pageSize: q.pageSize,
      rows: rows.map((r) => ({
        ...r,
        actorName:
          r.actorType === 'admin' ? (names.get(r.actorId)?.name ?? 'Former staff') : r.actorType,
        actorEmail: r.actorType === 'admin' ? (names.get(r.actorId)?.email ?? null) : null,
      })),
    });
  }
}
