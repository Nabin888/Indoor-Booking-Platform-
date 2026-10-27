import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Queue, Worker } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { Database } from './core';
import { NestSmsError, NestSmsService } from './nestsms';

const MINUTE = 60_000;
const REMINDER_LEAD = 20 * MINUTE;
const MAX_LATENESS = 5 * MINUTE;
const DISPATCH_LEASE = 90_000;
const MAX_ATTEMPTS = 4;
const PAGE_SIZE = 200;
const bookingInclude = { user: true, venue: true, payment: true } as const;
type ReminderBooking = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

export function smsRemindersEnabled() {
  return (
    process.env.SMS_MODE === 'nestsms' &&
    process.env.SMS_REMINDERS_ENABLED === 'true' &&
    Boolean(process.env.NESTSMS_API_KEY?.trim())
  );
}

export const reminderDueAt = (startsAt: Date) => new Date(startsAt.getTime() - REMINDER_LEAD);

/** No outbound message is eligible solely because a mobile client says it paid. */
export function reminderIneligibility(
  booking: ReminderBooking | null,
  snapshotStart: Date,
  now: Date,
): string | null {
  if (!booking || booking.status !== 'CONFIRMED') return 'BOOKING_NOT_CONFIRMED';
  if (+booking.startsAt !== +snapshotStart) return 'BOOKING_RESCHEDULED';
  if (booking.startsAt <= now) return 'BOOKING_STARTED';
  if (
    !booking.payment ||
    booking.payment.status !== 'VERIFIED' ||
    booking.payment.providerReference?.startsWith('DEV-') ||
    booking.payment.provider === 'development'
  )
    return 'PAYMENT_NOT_VERIFIED';
  const confirmation = booking.confirmedAt ?? booking.payment.verifiedAt;
  const dueAt = reminderDueAt(booking.startsAt);
  if (!confirmation) return 'CONFIRMATION_TIME_UNKNOWN';
  if (confirmation > dueAt) return 'CONFIRMED_INSIDE_REMINDER_WINDOW';
  if (now.getTime() > dueAt.getTime() + MAX_LATENESS) return 'REMINDER_TOO_LATE';
  if (!/^(?:\+977)?9[78]\d{8}$/.test(booking.user.phone)) return 'PHONE_INELIGIBLE';
  return null;
}

function shortText(value: string, length: number) {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, length);
}

export function bookingReminderMessage(booking: ReminderBooking) {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kathmandu',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(booking.startsAt)
    .toUpperCase();
  // Booking.code is the private entry credential: it must not be sent in SMS.
  return `Hi ${shortText(booking.user.name, 24) || 'player'}, your Keldim booking at ${shortText(booking.venue.name, 48)} starts at ${time} Nepal time. Please arrive on time. Booking: ${booking.id.slice(0, 8)}.`;
}

function retryDelay(attempt: number, retryAfterSeconds?: number) {
  return Math.max(
    Math.min(120_000, 10_000 * 2 ** Math.max(0, attempt - 1)) + Math.floor(Math.random() * 3000),
    Math.max(0, retryAfterSeconds ?? 0) * 1000,
  );
}

/**
 * PostgreSQL is the durable scheduling source; BullMQ provides delayed wake-ups.
 * A crashed/ambiguous in-flight send is never retried automatically: without a
 * provider idempotency key, claiming exactly-once delivery would be misleading.
 */
@Injectable()
export class SmsReminderWorker implements OnModuleInit, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;
  private timer?: ReturnType<typeof setInterval>;
  private reconciling = false;
  private cursor?: { startsAt: Date; id: string };

  constructor(
    @Inject(Database) private db: Database,
    @Inject(NestSmsService) private sms: NestSmsService,
  ) {}

  async onModuleInit() {
    if (!smsRemindersEnabled()) return;
    const url = new URL(process.env.REDIS_URL!);
    const connection = {
      host: url.hostname,
      port: Number(url.port || 6379),
      username: url.username ? decodeURIComponent(url.username) : undefined,
      password: url.password ? decodeURIComponent(url.password) : undefined,
      db: Number(url.pathname.slice(1) || 0),
      ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    };
    this.queue = new Queue('booking-sms-reminders', { connection });
    this.worker = new Worker('booking-sms-reminders', (job) => this.process(job.data.reminderId), {
      connection,
      concurrency: 4,
    });
    this.worker.on('error', () => console.error('SMS reminder queue connection failed'));
    this.worker.on('failed', () => console.error('SMS reminder requires reconciliation'));
    this.timer = setInterval(() => {
      void this.reconcile().catch(() => console.error('SMS reminder reconciliation failed'));
    }, 15_000);
    this.timer.unref();
    void this.reconcile().catch(() => console.error('SMS reminder reconciliation failed'));
  }

  /** Public for deterministic mock-clock tests, not an HTTP send endpoint. */
  async reconcile(now = new Date()) {
    if (!smsRemindersEnabled() || this.reconciling) return;
    this.reconciling = true;
    try {
      // If the process died after claiming, the provider may have accepted it.
      await this.db.smsReminder.updateMany({
        where: { status: 'DISPATCHING', leaseUntil: { lte: now } },
        data: {
          status: 'UNKNOWN',
          lastErrorCode: 'DISPATCH_OUTCOME_UNKNOWN',
          leaseUntil: null,
          claimToken: null,
        },
      });
      await this.db.smsReminder.updateMany({
        where: { status: 'PENDING', dueAt: { lt: new Date(+now - MAX_LATENESS) } },
        data: { status: 'SKIPPED', lastErrorCode: 'REMINDER_TOO_LATE' },
      });
      // Keyset pagination prevents a busy first page starving later bookings.
      for (let page = 0; page < 4; page++) {
        const cursor = this.cursor;
        const rows = await this.db.booking.findMany({
          where: {
            status: 'CONFIRMED',
            startsAt: { gt: now, lte: new Date(+now + 86_400_000) },
            ...(cursor
              ? {
                  OR: [
                    { startsAt: { gt: cursor.startsAt } },
                    { startsAt: cursor.startsAt, id: { gt: cursor.id } },
                  ],
                }
              : {}),
          },
          include: bookingInclude,
          orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
          take: PAGE_SIZE,
        });
        for (const booking of rows) await this.schedule(booking, now);
        const last = rows.at(-1);
        this.cursor =
          last && rows.length === PAGE_SIZE ? { startsAt: last.startsAt, id: last.id } : undefined;
        if (!this.cursor) break;
      }
      const pending = await this.db.smsReminder.findMany({
        where: { status: 'PENDING', nextAttemptAt: { lte: new Date(+now + 86_400_000) } },
        orderBy: [{ nextAttemptAt: 'asc' }, { id: 'asc' }],
        take: PAGE_SIZE,
      });
      for (const reminder of pending) {
        if (!this.queue) continue; // Integration tests invoke process explicitly.
        await this.queue.add(
          'remind',
          { reminderId: reminder.id },
          {
            jobId: `sms-${reminder.id}-${reminder.attempts}-${+reminder.nextAttemptAt}`,
            delay: Math.max(0, +reminder.nextAttemptAt - Date.now()),
            attempts: 1, // Only the database may authorize a safe rejected-send retry.
            removeOnComplete: { age: 86_400 },
            removeOnFail: { age: 604_800 },
          },
        );
      }
    } finally {
      this.reconciling = false;
    }
  }

  private async schedule(booking: ReminderBooking, now: Date) {
    // Invalidate queued snapshots before scheduling an updated start time.
    const previous = await this.db.smsReminder.findFirst({ where: { bookingId: booking.id } });
    await this.db.smsReminder.updateMany({
      where: { bookingId: booking.id, startsAt: { not: booking.startsAt }, status: 'PENDING' },
      data: { status: 'SKIPPED', lastErrorCode: 'BOOKING_RESCHEDULED' },
    });
    const reason =
      previous && +previous.startsAt !== +booking.startsAt && reminderDueAt(booking.startsAt) < now
        ? 'RESCHEDULED_INSIDE_REMINDER_WINDOW'
        : reminderIneligibility(booking, booking.startsAt, now);
    await this.db.smsReminder.upsert({
      where: { bookingId_startsAt: { bookingId: booking.id, startsAt: booking.startsAt } },
      update: {},
      create: {
        bookingId: booking.id,
        startsAt: booking.startsAt,
        dueAt: reminderDueAt(booking.startsAt),
        nextAttemptAt: reminderDueAt(booking.startsAt),
        ...(reason ? { status: 'SKIPPED', lastErrorCode: reason } : {}),
      },
    });
  }

  async process(id: string, now = new Date()) {
    if (!smsRemindersEnabled()) return;
    const clockStartedAt = Date.now();
    const freshNow = () => new Date(+now + Math.max(0, Date.now() - clockStartedAt));
    const token = randomUUID();
    const claimed = await this.db.$transaction(async (tx) => {
      const row = await tx.smsReminder.findUnique({ where: { id } });
      if (!row || row.status !== 'PENDING' || row.nextAttemptAt > now || row.dueAt > now)
        return null;
      // Serialize the claim with the booking cancellation/confirmation lock.
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${row.bookingId}::uuid FOR UPDATE`;
      const booking = await tx.booking.findUnique({
        where: { id: row.bookingId },
        include: bookingInclude,
      });
      const reason = reminderIneligibility(booking, row.startsAt, now);
      if (reason) {
        await tx.smsReminder.updateMany({
          where: { id, status: 'PENDING' },
          data: { status: 'SKIPPED', lastErrorCode: reason },
        });
        return null;
      }
      const changed = await tx.smsReminder.updateMany({
        where: { id, status: 'PENDING', nextAttemptAt: { lte: now } },
        data: {
          status: 'DISPATCHING',
          attempts: { increment: 1 },
          claimToken: token,
          dispatchStartedAt: now,
          leaseUntil: new Date(+now + DISPATCH_LEASE),
          lastErrorCode: null,
        },
      });
      return changed.count ? { ...row, attempts: row.attempts + 1 } : null;
    });
    if (!claimed) return;
    const finish = (status: string, lastErrorCode: string) =>
      this.db.smsReminder.updateMany({
        where: { id, status: 'DISPATCHING', claimToken: token },
        data: { status, lastErrorCode, leaseUntil: null, claimToken: null },
      });
    let requestStarted = false;
    try {
      // Query again immediately before outbound I/O; never hold a database lock
      // across a provider call or delay an otherwise successful booking commit.
      const booking = await this.db.booking.findUnique({
        where: { id: claimed.bookingId },
        include: bookingInclude,
      });
      const checkedAt = freshNow();
      const reason = reminderIneligibility(booking, claimed.startsAt, checkedAt);
      if (reason || !booking) {
        await finish('SKIPPED', reason ?? 'BOOKING_MISSING');
        return;
      }
      if (+checkedAt >= +now + DISPATCH_LEASE) {
        await finish('SKIPPED', 'PRE_SEND_CHECK_STALE');
        return;
      }
      requestStarted = true;
      const receipt = await this.sms.sendTransactional(
        booking.user.phone,
        bookingReminderMessage(booking),
      );
      await this.db.$transaction(async (tx) => {
        const delivery = await tx.smsDelivery.upsert({
          where: { reference: `reminder:${id}` },
          update: {},
          create: {
            reference: `reminder:${id}`,
            purpose: 'REMINDER',
            messageId: receipt.messageId,
            batchId: receipt.batchId,
            status: 'QUEUED',
            nextStatusAt:
              receipt.messageId || receipt.batchId ? new Date(+freshNow() + MINUTE) : null,
            lastErrorCode: receipt.messageId || receipt.batchId ? null : 'NO_DELIVERY_ID',
            expiresAt: new Date(+freshNow() + 86_400_000),
          },
        });
        await tx.smsReminder.updateMany({
          where: { id, status: 'DISPATCHING', claimToken: token },
          data: {
            status: 'ACCEPTED',
            acceptedAt: freshNow(),
            deliveryId: delivery.id,
            leaseUntil: null,
            claimToken: null,
          },
        });
      });
    } catch (error) {
      if (
        error instanceof NestSmsError &&
        !error.ambiguous &&
        error.retryable &&
        claimed.attempts < MAX_ATTEMPTS
      ) {
        const nextAttemptAt = new Date(
          +freshNow() + retryDelay(claimed.attempts, error.retryAfterSeconds),
        );
        if (+nextAttemptAt <= +claimed.dueAt + MAX_LATENESS && +nextAttemptAt < +claimed.startsAt) {
          await this.db.smsReminder.updateMany({
            where: { id, status: 'DISPATCHING', claimToken: token },
            data: {
              status: 'PENDING',
              nextAttemptAt,
              lastErrorCode: error.code,
              leaseUntil: null,
              claimToken: null,
            },
          });
          return;
        }
      }
      const ambiguous = requestStarted && (!(error instanceof NestSmsError) || error.ambiguous);
      await finish(
        ambiguous ? 'UNKNOWN' : 'FAILED',
        error instanceof NestSmsError
          ? error.code
          : requestStarted
            ? 'SEND_OUTCOME_UNKNOWN'
            : 'PRE_SEND_CHECK_FAILED',
      );
    }
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.worker?.close();
    await this.queue?.close();
  }
}
