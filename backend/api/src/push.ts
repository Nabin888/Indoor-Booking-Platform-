import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  NotFoundException,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type SendResponse } from 'firebase-admin/messaging';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { AuthRequest } from './auth';
import { Database, ok } from './core';
import { enqueuePush, type PushEvent } from './push-events';

const installationSchema = z.object({
  installationId: z.string().uuid(),
  installationSecret: z
    .string()
    .min(32)
    .max(128)
    .regex(/^[A-Za-z0-9_-]+$/),
});
export const registerDeviceSchema = installationSchema
  .extend({
    platform: z.enum(['android', 'ios']),
    token: z.string().min(20).max(4096).regex(/^\S+$/),
  })
  .strict();
const revokeDeviceSchema = installationSchema.strict();
type Registration = z.infer<typeof registerDeviceSchema>;
type Identity = AuthRequest['user'];
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const sameSecret = (stored: string, candidate: string) => {
  const digest = hash(candidate);
  return (
    stored.length === digest.length && timingSafeEqual(Buffer.from(stored), Buffer.from(digest))
  );
};
const isUniqueConflict = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

// Persist only an allowlisted code. Firebase errors can contain tokens or credential paths.
export function pushErrorCode(error: unknown) {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : '';
  switch (code) {
    case 'messaging/registration-token-not-registered':
    case 'messaging/invalid-registration-token':
      return 'INVALID_TOKEN';
    case 'app/invalid-credential':
    case 'app/invalid-app-options':
    case 'messaging/authentication-error':
    case 'messaging/mismatched-credential':
    case 'messaging/third-party-auth-error':
      return 'PROVIDER_CONFIGURATION';
    case 'messaging/invalid-argument':
    case 'messaging/invalid-payload':
    case 'messaging/payload-size-limit-exceeded':
      return 'INVALID_PAYLOAD';
    case 'messaging/quota-exceeded':
    case 'messaging/message-rate-exceeded':
    case 'messaging/device-message-rate-exceeded':
      return 'RATE_LIMITED';
    default:
      return 'PROVIDER_UNAVAILABLE';
  }
}
export const pushRetryDelay = (attempt: number) =>
  Math.min(3600000, 60000 * 2 ** Math.min(7, Math.max(0, attempt - 1)));

@Injectable()
export class FirebasePushSender {
  async send(
    event: {
      id: string;
      userId: string;
      type: string | null;
      targetId: string | null;
      title: string;
      body: string;
      /** Allowlisted in-app path; the app re-validates it before navigating. */
      link?: string | null;
    },
    tokens: string[],
    expiresAt = new Date(Date.now() + 24 * 3600000),
    imageUrl?: string | null,
  ): Promise<SendResponse[]> {
    // ADC resolves workload identity or a server-only GOOGLE_APPLICATION_CREDENTIALS path.
    // It is intentionally lazy: an unconfigured Firebase project must not prevent API startup.
    const appName = 'keldim-push';
    const app =
      getApps().find((candidate) => candidate.name === appName) ??
      initializeApp(
        {
          credential: applicationDefault(),
          ...(process.env.FIREBASE_PROJECT_ID
            ? { projectId: process.env.FIREBASE_PROJECT_ID }
            : {}),
        },
        appName,
      );
    const result = await getMessaging(app).sendEachForMulticast({
      tokens,
      notification: { title: event.title, body: event.body, ...(imageUrl ? { imageUrl } : {}) },
      data: {
        notificationId: event.id,
        eventId: event.id,
        userId: event.userId,
        type: event.type ?? '',
        targetId: event.targetId ?? '',
        ...(event.link ? { link: event.link } : {}),
      },
      android: {
        priority: 'high',
        ttl: Math.max(0, Math.min(24 * 3600000, expiresAt.getTime() - Date.now())),
        notification: { channelId: 'kheldim-updates', tag: event.id, sound: 'default' },
      },
      apns: {
        headers: {
          'apns-push-type': 'alert',
          'apns-priority': '10',
          'apns-collapse-id': event.id,
          'apns-expiration': String(Math.floor(expiresAt.getTime() / 1000)),
        },
        payload: { aps: { sound: 'default', threadId: 'keldim' } },
      },
    });
    return result.responses;
  }
}

@Injectable()
export class PushService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private busy = false;
  private stopped = false;
  constructor(
    @Inject(Database) private db: Database,
    @Inject(FirebasePushSender) private sender: FirebasePushSender,
  ) {}

  async register(identity: Identity, input: Registration) {
    try {
      const device = await this.db.$transaction(
        async (tx) => {
          const session = await tx.session.findFirst({
            where: {
              id: identity.sessionId,
              userId: identity.id,
              revokedAt: null,
              expiresAt: { gt: new Date() },
            },
          });
          if (!session)
            throw new UnauthorizedException('Your session expired. Please sign in again.');
          const existing = await tx.pushDevice.findUnique({
            where: { installationId: input.installationId },
          });
          if (existing && !sameSecret(existing.installationHash, input.installationSecret))
            throw new ConflictException(
              'This installation could not be verified. Reset push registration on this device.',
            );
          const tokenOwner = await tx.pushDevice.findUnique({ where: { token: input.token } });
          if (tokenOwner && tokenOwner.installationId !== input.installationId)
            throw new ConflictException(
              'This push token is already registered to another installation. Refresh the device token.',
            );
          if (!existing || !existing.active || existing.userId !== identity.id) {
            const count = await tx.pushDevice.count({
              where: {
                userId: identity.id,
                active: true,
                session: { revokedAt: null, expiresAt: { gt: new Date() } },
              },
            });
            if (count >= 20)
              throw new ConflictException('This account has reached its active push-device limit.');
          }
          return tx.pushDevice.upsert({
            where: { installationId: input.installationId },
            create: {
              installationId: input.installationId,
              installationHash: hash(input.installationSecret),
              userId: identity.id,
              sessionId: identity.sessionId,
              platform: input.platform,
              token: input.token,
            },
            update: {
              userId: identity.id,
              sessionId: identity.sessionId,
              platform: input.platform,
              token: input.token,
              active: true,
              lastSeenAt: new Date(),
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return { id: device.id, platform: device.platform, active: device.active };
    } catch (error) {
      if (isUniqueConflict(error))
        throw new ConflictException(
          'Push registration changed. Refresh the device token and retry.',
        );
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034')
        throw new ConflictException('Push registration changed. Please retry.');
      throw error;
    }
  }

  async revoke(identity: Identity, input: z.infer<typeof revokeDeviceSchema>) {
    // The session condition prevents a stale logout from disabling a newer account/session.
    await this.db.pushDevice.updateMany({
      where: {
        installationId: input.installationId,
        installationHash: hash(input.installationSecret),
        userId: identity.id,
        sessionId: identity.sessionId,
      },
      data: { active: false },
    });
    return null;
  }

  enqueue(event: PushEvent) {
    return this.db.$transaction((tx) => enqueuePush(tx, event));
  }

  onModuleInit() {
    if (process.env.FCM_ENABLED !== 'true') return;
    this.timer = setInterval(() => {
      void this.drain().catch(() => console.warn('Push dispatch deferred'));
    }, 5000);
    this.timer.unref();
    void this.drain().catch(() => console.warn('Push dispatch deferred'));
  }
  onModuleDestroy() {
    this.stopped = true;
    clearInterval(this.timer);
  }

  async drain() {
    if (this.busy || this.stopped || process.env.FCM_ENABLED !== 'true') return;
    this.busy = true;
    try {
      // Up to 50 notifications per 5 s tick (~36,000/hour) so campaigns drain in reasonable time.
      for (let i = 0; i < 50 && !this.stopped; i++) {
        const leaseToken = randomUUID();
        // SKIP LOCKED + a lease ownership token permits multiple API replicas.
        const rows = await this.db.$queryRaw<{ id: string }[]>(Prisma.sql`
          UPDATE "PushOutbox" SET "status" = 'PROCESSING', "leaseToken" = ${leaseToken}::uuid,
            "leaseUntil" = (NOW() AT TIME ZONE 'UTC') + INTERVAL '10 minutes', "attempts" = "attempts" + 1
          WHERE "id" IN (
            SELECT "id" FROM "PushOutbox"
            WHERE ("status" = 'PENDING' AND "nextAttemptAt" <= (NOW() AT TIME ZONE 'UTC'))
              OR ("status" = 'PROCESSING' AND "leaseUntil" < (NOW() AT TIME ZONE 'UTC'))
            ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED
          ) RETURNING "id"
        `);
        if (!rows[0]) break;
        await this.dispatchClaimed(rows[0].id, leaseToken);
      }
    } finally {
      this.busy = false;
    }
  }

  /** Internal worker operation; not exposed as an HTTP endpoint. */
  async dispatchClaimed(id: string, leaseToken: string) {
    const outbox = await this.db.pushOutbox.findFirst({
      where: { id, leaseToken, status: 'PROCESSING' },
      include: { notification: true },
    });
    if (!outbox) return;
    const finish = (status: string, lastError: string | null = null) =>
      this.db.pushOutbox.updateMany({
        where: { id, leaseToken },
        data: { status, lastError, leaseToken: null, leaseUntil: null, completedAt: new Date() },
      });
    const retry = (code: string) =>
      this.db.pushOutbox.updateMany({
        where: { id, leaseToken },
        data: {
          status: 'PENDING',
          lastError: code,
          leaseToken: null,
          leaseUntil: null,
          nextAttemptAt: new Date(Date.now() + pushRetryDelay(outbox.attempts)),
        },
      });
    if (outbox.expiresAt <= new Date()) {
      await finish('EXPIRED');
      return;
    }
    let deliveryDeadline = outbox.expiresAt;
    if (['booking_confirmed', 'booking_reminder'].includes(outbox.notification.type ?? '')) {
      const booking = outbox.notification.targetId
        ? await this.db.booking.findUnique({ where: { id: outbox.notification.targetId } })
        : null;
      const reminder = outbox.notification.type === 'booking_reminder';
      const validStatus = reminder
        ? booking?.status === 'CONFIRMED'
        : ['CONFIRMED', 'CHECKED_IN'].includes(booking?.status ?? '');
      if (
        !booking ||
        booking.userId !== outbox.notification.userId ||
        !validStatus ||
        (reminder ? booking.startsAt : booking.endsAt) <= new Date()
      ) {
        await finish('EXPIRED');
        return;
      }
      deliveryDeadline = new Date(
        Math.min(
          deliveryDeadline.getTime(),
          (reminder ? booking.startsAt : booking.endsAt).getTime(),
        ),
      );
    }
    let imageUrl: string | null = null;
    if (outbox.notification.campaignId) {
      // Preferences can change between fan-out and sending; check again at send time.
      const user = await this.db.user.findUnique({
        where: { id: outbox.notification.userId },
        select: { suspendedAt: true, marketingPushOptOut: true },
      });
      if (!user || user.suspendedAt || user.marketingPushOptOut) {
        await finish('OPTED_OUT');
        return;
      }
      const campaign = await this.db.notificationCampaign.findUnique({
        where: { id: outbox.notification.campaignId },
        select: { imageUrl: true, status: true },
      });
      if (campaign?.status === 'CANCELLED') {
        await finish('CANCELLED', 'CAMPAIGN_CANCELLED');
        return;
      }
      imageUrl = campaign?.imageUrl ?? null;
    }
    const activeDevices = await this.db.pushDevice.findMany({
      where: {
        userId: outbox.notification.userId,
        active: true,
        session: { revokedAt: null, expiresAt: { gt: new Date() } },
      },
      take: 20,
    });
    if (activeDevices.length)
      await this.db.pushDelivery.createMany({
        data: activeDevices.map((device) => ({ outboxId: id, deviceId: device.id })),
        skipDuplicates: true,
      });
    const pending = await this.db.pushDelivery.findMany({
      where: { outboxId: id, status: 'PENDING' },
    });
    const devicesById = new Map(activeDevices.map((device) => [device.id, device]));
    const deliverable = pending.filter((delivery) => devicesById.has(delivery.deviceId));
    const skipped = pending.filter((delivery) => !devicesById.has(delivery.deviceId));
    if (skipped.length)
      await this.db.pushDelivery.updateMany({
        where: { id: { in: skipped.map((delivery) => delivery.id) } },
        data: { status: 'SKIPPED' },
      });
    if (!deliverable.length) {
      const successful = await this.db.pushDelivery.count({
        where: { outboxId: id, status: 'DELIVERED' },
      });
      await finish(successful ? 'DELIVERED' : 'NO_DEVICES');
      return;
    }
    let results: SendResponse[];
    try {
      results = await this.sender.send(
        outbox.notification,
        deliverable.map((delivery) => devicesById.get(delivery.deviceId)!.token),
        deliveryDeadline,
        imageUrl,
      );
    } catch (error) {
      // Authentication/configuration failures leave durable work pending; never claim delivery.
      await retry(pushErrorCode(error));
      return;
    }
    let shouldRetry = false;
    for (const [index, delivery] of deliverable.entries()) {
      const response = results[index];
      const code = response?.success ? null : pushErrorCode(response?.error);
      const configuration = code === 'PROVIDER_CONFIGURATION';
      const attempts = delivery.attempts + (configuration ? 0 : 1);
      const status = response?.success
        ? 'DELIVERED'
        : code === 'INVALID_TOKEN'
          ? 'INVALID'
          : code === 'INVALID_PAYLOAD' || attempts >= 8
            ? 'FAILED'
            : 'PENDING';
      if (status === 'PENDING') shouldRetry = true;
      // A response for the old token must not deactivate a concurrently refreshed token.
      const sentDevice = devicesById.get(delivery.deviceId)!;
      await this.db.$transaction(async (tx) => {
        await tx.pushDelivery.update({
          where: { id: delivery.id },
          data: {
            status,
            attempts,
            lastError: code,
            deliveredAt: response?.success ? new Date() : null,
          },
        });
        if (status === 'INVALID')
          await tx.pushDevice.updateMany({
            where: {
              id: delivery.deviceId,
              token: sentDevice.token,
              sessionId: sentDevice.sessionId,
            },
            data: { active: false },
          });
      });
    }
    if (shouldRetry) await retry('RETRY_PENDING');
    else {
      const successful = await this.db.pushDelivery.count({
        where: { outboxId: id, status: 'DELIVERED' },
      });
      await finish(successful ? 'DELIVERED' : 'FAILED', successful ? null : 'NO_DELIVERIES');
    }
  }
}

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications/devices')
export class PushController {
  constructor(@Inject(PushService) private push: PushService) {}
  @Post()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  register(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.push.register(req.user, registerDeviceSchema.parse(body)).then(ok);
  }
  @Delete()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  revoke(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.push.revoke(req.user, revokeDeviceSchema.parse(body)).then(ok);
  }
  @Post('test')
  @Throttle({ default: { limit: 2, ttl: 60000 } })
  async test(@Req() req: AuthRequest, @Body() body: unknown) {
    if (
      process.env.NODE_ENV === 'production' ||
      process.env.FCM_ENABLED !== 'true' ||
      process.env.FCM_TEST_SEND_ENABLED !== 'true'
    )
      throw new NotFoundException();
    z.object({}).strict().parse(body);
    const notification = await this.push.enqueue({
      userId: req.user.id,
      reference: `push-test:${req.user.id}:${randomUUID()}`,
      title: 'Keldim push test',
      body: 'Test notification. No booking or payment has been made.',
      type: 'test',
      targetId: req.user.id,
    });
    return ok({ notificationId: notification.id, status: 'queued' });
  }
}
