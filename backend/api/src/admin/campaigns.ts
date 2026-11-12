import {
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Prisma, type NotificationCampaign } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { normalizeNepalPhone } from '@kheldim/domain';
import { Database, ok } from '../core';
import { enqueuePush } from '../push-events';
import { audit } from './audit';
import { deepLink, httpsUrl } from './content';
import { AdminController, Allow, StepUp, type AdminRequest } from './guard';
import { PlatformSettings } from './settings';

export const audienceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ALL') }).strict(),
  z.object({ type: z.literal('CITY'), city: z.string().trim().min(2).max(60) }).strict(),
  z.object({ type: z.literal('SPORT'), sportId: z.string().trim().min(1).max(50) }).strict(),
  z.object({ type: z.literal('VENUE_OWNERS') }).strict(),
  z.object({ type: z.literal('VENUE_CUSTOMERS'), venueId: z.string().min(1).max(120) }).strict(),
  z.object({ type: z.literal('NEW_USERS'), days: z.number().int().min(1).max(365) }).strict(),
  z.object({ type: z.literal('INACTIVE'), days: z.number().int().min(7).max(365) }).strict(),
  z.object({ type: z.literal('NO_BOOKINGS') }).strict(),
]);
export type Audience = z.infer<typeof audienceSchema>;
const PAID = ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'] as const;

/** Every audience excludes suspended accounts and people who opted out of marketing pushes. */
export function audienceWhere(audience: Audience, now = new Date()): Prisma.UserWhereInput {
  const base: Prisma.UserWhereInput = { suspendedAt: null, marketingPushOptOut: false };
  const days = (n: number) => new Date(now.getTime() - n * 86400000);
  switch (audience.type) {
    case 'ALL':
      return base;
    case 'CITY':
      return {
        ...base,
        bookings: {
          some: {
            status: { in: [...PAID] },
            venue: { city: { equals: audience.city, mode: 'insensitive' } },
          },
        },
      };
    case 'SPORT':
      return {
        ...base,
        bookings: {
          some: { status: { in: [...PAID] }, slot: { court: { sportId: audience.sportId } } },
        },
      };
    case 'VENUE_OWNERS':
      return { ...base, role: 'VENUE_OWNER', venues: { some: { status: 'APPROVED' } } };
    case 'VENUE_CUSTOMERS':
      return {
        ...base,
        bookings: { some: { venueId: audience.venueId, status: { in: [...PAID] } } },
      };
    case 'NEW_USERS':
      return { ...base, createdAt: { gte: days(audience.days) } };
    case 'INACTIVE':
      // Sessions rotate on every token refresh, so the newest session marks last app activity.
      return {
        ...base,
        createdAt: { lt: days(audience.days) },
        sessions: { none: { createdAt: { gte: days(audience.days) } } },
      };
    case 'NO_BOOKINGS':
      return { ...base, role: 'PLAYER', bookings: { none: { status: { in: [...PAID] } } } };
  }
}
export function describeAudience(audience: Audience) {
  switch (audience.type) {
    case 'ALL':
      return 'All players who allow marketing notifications';
    case 'CITY':
      return `Players who booked in ${audience.city}`;
    case 'SPORT':
      return `Players who booked ${audience.sportId}`;
    case 'VENUE_OWNERS':
      return 'Owners of approved venues';
    case 'VENUE_CUSTOMERS':
      return `Customers of venue ${audience.venueId}`;
    case 'NEW_USERS':
      return `Joined in the last ${audience.days} days`;
    case 'INACTIVE':
      return `Not active for ${audience.days} days`;
    case 'NO_BOOKINGS':
      return 'Players without a completed booking';
  }
}
const editable = z
  .object({
    name: z.string().trim().min(3).max(80),
    title: z.string().trim().min(3).max(65),
    body: z.string().trim().min(3).max(240),
    imageUrl: httpsUrl.nullable().default(null),
    link: deepLink.nullable().default(null),
    audience: audienceSchema,
  })
  .strict();

@Injectable()
export class CampaignService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(PlatformSettings) private settings: PlatformSettings,
  ) {}
  async preview(audience: Audience) {
    const where = audienceWhere(audience);
    const [recipients, reachable] = await Promise.all([
      this.db.user.count({ where }),
      this.db.user.count({
        where: {
          ...where,
          pushDevices: {
            some: { active: true, session: { revokedAt: null, expiresAt: { gt: new Date() } } },
          },
        },
      }),
    ]);
    return { recipients, reachable, description: describeAudience(audience) };
  }
  async stats(id: string) {
    const [notifications, outbox, deliveries] = await Promise.all([
      this.db.notification.count({ where: { campaignId: id } }),
      this.db.pushOutbox.groupBy({
        by: ['status'],
        where: { notification: { campaignId: id } },
        _count: { _all: true },
      }),
      this.db.pushDelivery.groupBy({
        by: ['status'],
        where: { outbox: { notification: { campaignId: id } } },
        _count: { _all: true },
      }),
    ]);
    const map = (rows: { status: string; _count: { _all: number } }[]) =>
      Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
    return {
      recipients: notifications,
      // Recipient-level outcome: DELIVERED here means FCM accepted it for at least one device.
      outbox: map(outbox),
      // Device-level outcome as reported by FCM. Acceptance is not proof of display on the device.
      devices: map(deliveries),
    };
  }
  private async move(
    admin: AdminRequest['admin'],
    id: string,
    action: string,
    apply: (
      tx: Prisma.TransactionClient,
      campaign: NotificationCampaign,
    ) => Promise<Prisma.NotificationCampaignUpdateInput>,
    reason?: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "NotificationCampaign" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const campaign = await tx.notificationCampaign.findUnique({ where: { id } });
      if (!campaign) throw new NotFoundException('Campaign not found');
      const data = await apply(tx, campaign);
      const updated = await tx.notificationCampaign.update({ where: { id }, data });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action,
        entityType: 'NotificationCampaign',
        entityId: id,
        before: { status: campaign.status, scheduledAt: campaign.scheduledAt },
        after: {
          status: updated.status,
          scheduledAt: updated.scheduledAt,
          audienceSize: updated.audienceSize,
        },
        reason,
        requestId: admin.requestId,
      });
      return updated;
    });
  }
  async create(admin: AdminRequest['admin'], input: z.infer<typeof editable>) {
    return this.db.$transaction(async (tx) => {
      const campaign = await tx.notificationCampaign.create({
        data: {
          ...input,
          audience: input.audience as Prisma.InputJsonValue,
          createdById: admin.id,
        },
      });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action: 'campaign.created',
        entityType: 'NotificationCampaign',
        entityId: campaign.id,
        after: input,
        requestId: admin.requestId,
      });
      return campaign;
    });
  }
  update(admin: AdminRequest['admin'], id: string, input: Partial<z.infer<typeof editable>>) {
    return this.move(admin, id, 'campaign.updated', async (_tx, c) => {
      if (c.status !== 'DRAFT')
        throw new ConflictException('Only drafts can be edited. Cancel and duplicate it instead.');
      return {
        ...input,
        ...(input.audience ? { audience: input.audience as Prisma.InputJsonValue } : {}),
      };
    });
  }
  submit(admin: AdminRequest['admin'], id: string) {
    return this.move(admin, id, 'campaign.submitted', async (_tx, c) => {
      if (c.status !== 'DRAFT')
        throw new ConflictException('Only drafts can be submitted for approval.');
      const { recipients } = await this.preview(audienceSchema.parse(c.audience));
      if (!recipients) throw new ConflictException('This audience has no recipients.');
      return { status: 'PENDING_APPROVAL', audienceSize: recipients };
    });
  }
  async approve(
    admin: AdminRequest['admin'],
    id: string,
    input: { scheduledAt: Date | null; allowDuplicate: boolean; reason?: string },
  ) {
    const fourEyesAbove = await this.settings.get('campaignFourEyesAbove');
    return this.move(
      admin,
      id,
      'campaign.approved',
      async (tx, c) => {
        if (c.status !== 'PENDING_APPROVAL')
          throw new ConflictException('Only campaigns awaiting approval can be scheduled.');
        const { recipients } = await this.preview(audienceSchema.parse(c.audience));
        if (!recipients) throw new ConflictException('This audience has no recipients.');
        if (recipients > fourEyesAbove && c.createdById === admin.id)
          throw new ConflictException(
            `Campaigns reaching more than ${fourEyesAbove.toLocaleString('en-US')} people must be approved by a different staff member.`,
          );
        const scheduledAt = input.scheduledAt ?? new Date();
        if (scheduledAt.getTime() < Date.now() - 60000)
          throw new ConflictException('Choose a time in the future.');
        if (scheduledAt.getTime() > Date.now() + 90 * 86400000)
          throw new ConflictException('Schedule within the next 90 days.');
        const duplicate = await tx.notificationCampaign.findFirst({
          where: {
            id: { not: id },
            title: c.title,
            body: c.body,
            status: { in: ['SCHEDULED', 'SENDING', 'SENT'] },
            OR: [
              { scheduledAt: { gte: new Date(Date.now() - 86400000) } },
              { status: 'SCHEDULED' },
            ],
          },
        });
        if (duplicate && !(input.allowDuplicate && input.reason))
          throw new ConflictException(
            `An identical campaign (“${duplicate.name}”) was sent or scheduled in the last 24 hours. Confirm with a reason to send again.`,
          );
        return {
          status: 'SCHEDULED',
          scheduledAt,
          approvedById: admin.id,
          approvedAt: new Date(),
          audienceSize: recipients,
        };
      },
      input.reason,
    );
  }
  async cancel(admin: AdminRequest['admin'], id: string, reason: string) {
    return this.move(
      admin,
      id,
      'campaign.cancelled',
      async (tx, c) => {
        if (['CANCELLED', 'FAILED'].includes(c.status))
          throw new ConflictException('This campaign has already ended.');
        // Stops anything not yet handed to FCM. Already accepted pushes cannot be recalled.
        const stopped = await tx.pushOutbox.updateMany({
          where: { status: 'PENDING', notification: { campaignId: id } },
          data: { status: 'CANCELLED', completedAt: new Date(), lastError: 'CAMPAIGN_CANCELLED' },
        });
        return {
          status: 'CANCELLED',
          cancelledAt: new Date(),
          lastError: stopped.count ? `${stopped.count} undelivered pushes stopped` : null,
        };
      },
      reason,
    );
  }
  async test(admin: AdminRequest['admin'], id: string, phone: string) {
    const campaign = await this.db.notificationCampaign.findUnique({ where: { id } });
    if (!campaign) throw new NotFoundException('Campaign not found');
    const user = await this.db.user.findUnique({ where: { phone: normalizeNepalPhone(phone) } });
    if (!user) throw new NotFoundException('No Kheldim account uses this phone number.');
    const devices = await this.db.pushDevice.count({ where: { userId: user.id, active: true } });
    await this.db.$transaction(async (tx) => {
      // Each test is its own event; it is not linked to the campaign's delivery statistics.
      const notification = await enqueuePush(tx, {
        userId: user.id,
        reference: `campaign-test:${id}:${randomUUID()}`,
        type: 'campaign',
        targetId: id,
        title: `[Test] ${campaign.title}`,
        body: campaign.body,
      });
      await tx.notification.update({
        where: { id: notification.id },
        data: { link: campaign.link },
      });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action: 'campaign.test_sent',
        entityType: 'NotificationCampaign',
        entityId: id,
        after: { recipientUserId: user.id },
        requestId: admin.requestId,
      });
    });
    return {
      queued: true,
      activeDevices: devices,
      providerEnabled: process.env.FCM_ENABLED === 'true',
    };
  }
}

/** Claims due campaigns once (SKIP LOCKED) and fans out idempotently into the push outbox. */
@Injectable()
export class CampaignDispatcher implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private busy = false;
  constructor(@Inject(Database) private db: Database) {}
  onModuleInit() {
    if (process.env.CAMPAIGNS_ENABLED === 'false') return;
    this.timer = setInterval(
      () => void this.tick().catch(() => console.error('Campaign dispatch deferred')),
      15000,
    );
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async tick() {
    if (this.busy) return 0;
    this.busy = true;
    try {
      let handled = 0;
      for (let id = await this.claim(); id; id = await this.claim()) {
        await this.fanOut(id);
        handled++;
      }
      return handled;
    } finally {
      this.busy = false;
    }
  }
  /** One row, one winner: concurrent replicas skip a campaign another one has locked. */
  async claim() {
    const rows = await this.db.$queryRaw<{ id: string }[]>(Prisma.sql`
      UPDATE "NotificationCampaign" SET "status" = 'SENDING', "startedAt" = NOW(), "updatedAt" = NOW()
      WHERE "id" = (
        SELECT "id" FROM "NotificationCampaign"
        WHERE ("status" = 'SCHEDULED' AND "scheduledAt" <= NOW())
           OR ("status" = 'SENDING' AND "startedAt" < NOW() - INTERVAL '15 minutes')
        ORDER BY "scheduledAt" LIMIT 1 FOR UPDATE SKIP LOCKED
      ) RETURNING "id"`);
    return rows[0]?.id ?? null;
  }
  async fanOut(id: string) {
    const campaign = await this.db.notificationCampaign.findUniqueOrThrow({ where: { id } });
    try {
      const where = audienceWhere(audienceSchema.parse(campaign.audience));
      const expiresAt = new Date(Date.now() + 24 * 3600000);
      let cursor: string | undefined;
      for (;;) {
        const users = await this.db.user.findMany({
          where,
          select: { id: true },
          orderBy: { id: 'asc' },
          take: 500,
          ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
        });
        if (!users.length) break;
        cursor = users.at(-1)!.id;
        // The unique reference makes a re-run after a crash skip people already queued.
        await this.db.notification.createMany({
          data: users.map((u) => ({
            userId: u.id,
            reference: `campaign:${id}:${u.id}`,
            type: 'campaign',
            targetId: id,
            title: campaign.title,
            body: campaign.body,
            link: campaign.link,
            campaignId: id,
          })),
          skipDuplicates: true,
        });
        await this.db.$executeRaw`
          INSERT INTO "PushOutbox" ("id", "notificationId", "expiresAt")
          SELECT gen_random_uuid(), n."id", ${expiresAt}
          FROM "Notification" n
          WHERE n."campaignId" = ${id}::uuid
            AND NOT EXISTS (SELECT 1 FROM "PushOutbox" o WHERE o."notificationId" = n."id")
          ON CONFLICT ("notificationId") DO NOTHING`;
        // A cancellation during fan-out stops further batches.
        const current = await this.db.notificationCampaign.findUnique({
          where: { id },
          select: { status: true },
        });
        if (current?.status !== 'SENDING') return;
      }
      const recipients = await this.db.notification.count({ where: { campaignId: id } });
      await this.db.notificationCampaign.updateMany({
        where: { id, status: 'SENDING' },
        data: { status: 'SENT', completedAt: new Date(), audienceSize: recipients },
      });
    } catch {
      await this.db.notificationCampaign.updateMany({
        where: { id, status: 'SENDING' },
        data: {
          status: 'FAILED',
          lastError: 'Fan-out failed; queued recipients are kept. Contact engineering.',
        },
      });
    }
  }
}

const reason = z.string().trim().min(3).max(500);
@AdminController('Campaigns')
@Controller('admin/campaigns')
export class CampaignsController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(CampaignService) private campaigns: CampaignService,
  ) {}
  @Allow('campaigns.create') @Get() async list() {
    const rows = await this.db.notificationCampaign.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const staff = await this.db.adminUser.findMany({
      where: {
        id: {
          in: [
            ...new Set(
              rows.flatMap((r) => [r.createdById, r.approvedById].filter(Boolean) as string[]),
            ),
          ],
        },
      },
      select: { id: true, name: true },
    });
    const names = new Map(staff.map((s) => [s.id, s.name]));
    return ok(
      rows.map((r) => ({
        ...r,
        createdBy: names.get(r.createdById) ?? 'Staff',
        approvedBy: r.approvedById ? (names.get(r.approvedById) ?? 'Staff') : null,
        audienceLabel: describeAudience(audienceSchema.parse(r.audience)),
      })),
    );
  }
  @Allow('campaigns.create') @Get(':id') async detail(@Param('id') id: string) {
    const campaign = await this.db.notificationCampaign.findUnique({
      where: { id: z.string().uuid().parse(id) },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');
    return ok({
      campaign,
      stats: await this.campaigns.stats(campaign.id),
      providerEnabled: process.env.FCM_ENABLED === 'true',
    });
  }
  @Allow('campaigns.create') @Post('preview') preview(@Body() body: unknown) {
    return this.campaigns
      .preview(audienceSchema.parse((body as { audience?: unknown })?.audience))
      .then(ok);
  }
  @Allow('campaigns.create') @Post() create(@Req() req: AdminRequest, @Body() body: unknown) {
    return this.campaigns.create(req.admin, editable.parse(body)).then(ok);
  }
  @Allow('campaigns.create') @Patch(':id') update(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.campaigns
      .update(req.admin, z.string().uuid().parse(id), editable.partial().parse(body))
      .then(ok);
  }
  @Allow('campaigns.create') @Post(':id/submit') submit(
    @Req() req: AdminRequest,
    @Param('id') id: string,
  ) {
    return this.campaigns.submit(req.admin, z.string().uuid().parse(id)).then(ok);
  }
  @Allow('campaigns.create')
  @Post(':id/test')
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  test(@Req() req: AdminRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = z
      .object({ phone: z.string().trim().min(10).max(16) })
      .strict()
      .parse(body);
    return this.campaigns.test(req.admin, z.string().uuid().parse(id), input.phone).then(ok);
  }
  @Allow('campaigns.publish') @StepUp() @Post(':id/approve') approve(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({
        scheduledAt: z.coerce.date().nullable().default(null),
        allowDuplicate: z.boolean().default(false),
        reason: z.string().trim().max(500).optional(),
      })
      .strict()
      .parse(body ?? {});
    return this.campaigns.approve(req.admin, z.string().uuid().parse(id), input).then(ok);
  }
  @Allow('campaigns.publish') @Post(':id/cancel') cancel(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z.object({ reason }).strict().parse(body);
    return this.campaigns.cancel(req.admin, z.string().uuid().parse(id), input.reason).then(ok);
  }
}
