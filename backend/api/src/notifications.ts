import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { Database } from './core';
import { PaymentService } from './payments';
import { expireHolds } from './catalog';
import { AvailabilityFeed } from './realtime';
import { enqueuePush } from './push-events';
export async function enqueueBookingReminder(db: Database, bookingId: string) {
  return db.$transaction(async (tx) => {
    // Serialize with cancellation. Delayed jobs must not announce a cancelled
    // booking or a game that has already started.
    await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${bookingId}::uuid FOR UPDATE`;
    const b = await tx.booking.findUnique({ where: { id: bookingId } });
    if (!b || b.status !== 'CONFIRMED' || b.startsAt <= new Date()) return;
    await enqueuePush(tx, {
      userId: b.userId,
      reference: `reminder:${b.id}`,
      type: 'booking_reminder',
      targetId: b.id,
      title: 'Your game starts soon',
      body: 'Your booked court time is coming up. Open Keldim for the details.',
    });
  });
}
/** Reconciles confirmed bookings into idempotent delayed jobs. Database is the durable outbox. */
@Injectable()
export class ReminderWorker implements OnModuleInit, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;
  private paymentQueue?: Queue;
  private paymentWorker?: Worker;
  private timer?: ReturnType<typeof setInterval>;
  constructor(
    @Inject(Database) private db: Database,
    @Inject(PaymentService) private payments: PaymentService,
    @Optional() @Inject(AvailabilityFeed) private feed?: AvailabilityFeed,
  ) {}
  async onModuleInit() {
    const url = new URL(process.env.REDIS_URL!);
    const connection = {
      host: url.hostname,
      port: Number(url.port || 6379),
      password: url.password || undefined,
      ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    };
    this.queue = new Queue('booking-reminders', { connection });
    this.worker = new Worker(
      'booking-reminders',
      (job) => enqueueBookingReminder(this.db, job.data.bookingId),
      { connection, concurrency: 4 },
    );
    this.worker.on('error', () => console.error('Reminder queue connection failed'));
    if (process.env.PAYMENT_MODE !== 'development') {
      this.paymentQueue = new Queue('payment-verification', { connection });
      this.paymentWorker = new Worker(
        'payment-verification',
        async (job) => {
          const payment = await this.db.payment.findUnique({
            where: { bookingId: job.data.bookingId },
            include: { booking: true },
          });
          if (!payment || payment.status === 'VERIFIED') return;
          await this.payments.verify(payment.bookingId, payment.booking.userId);
        },
        { connection, concurrency: 3 },
      );
      this.paymentWorker.on('error', () =>
        console.error('Payment verification queue connection failed'),
      );
      this.paymentWorker.on('failed', (job) =>
        console.error('Payment verification needs retry or review', job?.id),
      );
    }
    this.timer = setInterval(() => {
      void this.reconcile().catch(() => console.error('Reminder reconciliation failed'));
    }, 30000);
    this.timer.unref();
  }
  private async reconcile() {
    this.feed?.announce(...(await expireHolds(this.db)));
    const rows = await this.db.booking.findMany({
      where: {
        status: 'CONFIRMED',
        startsAt: { gt: new Date(), lte: new Date(Date.now() + 86400000) },
      },
      take: 1000,
    });
    for (const row of rows)
      await this.queue!.add(
        'remind',
        { bookingId: row.id },
        {
          jobId: `reminder-${row.id}`,
          delay: Math.max(0, row.startsAt.getTime() - Date.now() - 3600000),
          attempts: 5,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: { age: 172800 },
          removeOnFail: { age: 604800 },
        },
      );
    if (this.paymentQueue) {
      const pending = await this.db.payment.findMany({
        where: { status: 'PENDING', createdAt: { gte: new Date(Date.now() - 86400000) } },
        take: 1000,
      });
      for (const payment of pending)
        await this.paymentQueue.add(
          'verify',
          { bookingId: payment.bookingId },
          {
            jobId: `payment-${payment.id}`,
            delay: 60000,
            attempts: 8,
            backoff: { type: 'exponential', delay: 30000 },
            removeOnComplete: { age: 172800 },
            removeOnFail: { age: 604800 },
          },
        );
    }
  }
  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.worker?.close();
    await this.queue?.close();
    await this.paymentWorker?.close();
    await this.paymentQueue?.close();
  }
}
