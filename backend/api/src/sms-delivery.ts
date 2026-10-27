import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomInt } from 'node:crypto';
import { Database } from './core';
import { NestSmsError, NestSmsService } from './nestsms';

const retryDelay = (attempt: number) =>
  Math.min(15 * 60000, 60000 * 2 ** Math.min(attempt - 1, 4)) + randomInt(0, 15001);

/** Delivery receipts never verify an OTP or change the status of a booking. */
@Injectable()
export class SmsDeliveryWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private stopped = false;
  constructor(
    @Inject(Database) private db: Database,
    @Inject(NestSmsService) private provider: NestSmsService,
  ) {}

  onModuleInit() {
    if (process.env.SMS_MODE !== 'nestsms' || !process.env.NESTSMS_API_KEY) return;
    this.timer = setInterval(() => {
      void this.poll().catch(() => console.warn('SMS receipt check deferred'));
    }, 60000);
    this.timer.unref();
    void this.poll().catch(() => console.warn('SMS receipt check deferred'));
  }
  onModuleDestroy() {
    this.stopped = true;
    clearInterval(this.timer);
  }

  async poll() {
    if (this.running || this.stopped || process.env.SMS_MODE !== 'nestsms') return;
    this.running = true;
    try {
      const now = new Date();
      await this.db.smsDelivery.updateMany({
        where: { status: 'QUEUED', expiresAt: { lte: now } },
        data: { status: 'UNKNOWN', nextStatusAt: null, lastErrorCode: 'TRACKING_EXPIRED' },
      });
      // Advancing nextStatusAt atomically leases these read-only checks. Persist
      // UTC wall time explicitly: PostgreSQL may run in Asia/Kathmandu.
      const rows = await this.db.$queryRaw<
        { id: string; messageId: string | null; batchId: string | null; statusAttempts: number }[]
      >(Prisma.sql`
        UPDATE "SmsDelivery" SET "nextStatusAt" = (NOW() AT TIME ZONE 'UTC') + INTERVAL '10 minutes',
          "statusAttempts" = "statusAttempts" + 1
        WHERE "id" IN (
          SELECT "id" FROM "SmsDelivery"
          WHERE "status" = 'QUEUED' AND "nextStatusAt" <= (NOW() AT TIME ZONE 'UTC')
            AND "expiresAt" > (NOW() AT TIME ZONE 'UTC')
            AND ("messageId" IS NOT NULL OR "batchId" IS NOT NULL)
          ORDER BY "nextStatusAt" LIMIT 10 FOR UPDATE SKIP LOCKED
        ) RETURNING "id", "messageId", "batchId", "statusAttempts"
      `);
      for (const row of rows) {
        if (this.stopped) break;
        // A provider queue job ID is never an authorized delivery-status ID.
        const id = row.messageId ?? row.batchId;
        if (!id) continue;
        let status = 'QUEUED';
        let lastErrorCode: string | null = null;
        let retryAfterMs = 0;
        try {
          const receipt = await this.provider.status(id);
          if (receipt.status === 'delivered') status = 'DELIVERED';
          else if (receipt.status === 'failed') {
            status = 'FAILED';
            lastErrorCode = 'DELIVERY_FAILED';
          }
        } catch (error) {
          lastErrorCode = error instanceof NestSmsError ? error.code : 'STATUS_UNAVAILABLE';
          if (error instanceof NestSmsError) retryAfterMs = (error.retryAfterSeconds ?? 0) * 1000;
          // Explicit non-transient failures need operator review; never turn a
          // missing receipt into a new SMS submission.
          if (error instanceof NestSmsError && !error.retryable && !error.ambiguous)
            status = 'UNKNOWN';
        }
        if (status === 'QUEUED' && row.statusAttempts >= 8) {
          status = 'UNKNOWN';
          lastErrorCode = 'TRACKING_LIMIT';
        }
        await this.db.smsDelivery.updateMany({
          where: { id: row.id, status: 'QUEUED', statusAttempts: row.statusAttempts },
          data: {
            status,
            lastErrorCode,
            nextStatusAt:
              status === 'QUEUED'
                ? new Date(Date.now() + Math.max(retryAfterMs, retryDelay(row.statusAttempts)))
                : null,
          },
        });
      }
    } finally {
      this.running = false;
    }
  }
}
