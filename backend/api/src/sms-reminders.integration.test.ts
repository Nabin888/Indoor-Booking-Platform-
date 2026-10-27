import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomInt, randomUUID } from 'node:crypto';
import { Database } from './core';
import { NestSmsError, NestSmsService } from './nestsms';
import { SmsDeliveryWorker } from './sms-delivery';
import { reminderDueAt, SmsReminderWorker } from './sms-reminders';

// Isolated migrated PostgreSQL only. The provider is always a fake adapter:
// no credentials, HTTP requests, SMS charges or real bookings are involved.
describe.skipIf(process.env.RUN_INTEGRATION !== 'true')(
  'PostgreSQL SMS reminder integration',
  () => {
    const db = new Database();
    const now = new Date('2030-01-01T05:55:00.000Z');
    const startsAt = new Date('2030-01-01T06:15:00.000Z');
    const provider = { sendTransactional: vi.fn(), status: vi.fn() };
    const service = () => new SmsReminderWorker(db, provider as unknown as NestSmsService);
    const venueId = `sms-test-${randomUUID()}`;
    const receiptPrefix = `sms-integration:${randomUUID()}:`;
    let userId = '';
    const bookingIds: string[] = [];

    beforeAll(async () => {
      if (process.env.NODE_ENV === 'production')
        throw new Error('SMS integration tests cannot run in production');
      vi.stubEnv('SMS_MODE', 'nestsms');
      vi.stubEnv('SMS_REMINDERS_ENABLED', 'true');
      vi.stubEnv('NESTSMS_API_KEY', 'integration-provider-is-replaced-no-network');
      await db.$connect();
      const user = await db.user.create({
        data: {
          name: 'SMS integration player',
          phone: `+97798${String(randomInt(100_000_000)).padStart(8, '0')}`,
        },
      });
      userId = user.id;
      await db.venue.create({
        data: {
          id: venueId,
          ownerId: userId,
          name: 'SMS integration arena',
          location: 'Test',
          city: 'Test',
          latitude: 0,
          longitude: 0,
          image: '',
          amenities: [],
        },
      });
    }, 30_000);

    beforeEach(() => {
      provider.sendTransactional
        .mockReset()
        .mockResolvedValue({ status: 'queued', messageId: randomUUID(), batchId: randomUUID() });
      provider.status.mockReset().mockResolvedValue({ status: 'delivered' });
    });

    afterEach(async () => {
      if (bookingIds.length) {
        const reminders = await db.smsReminder.findMany({
          where: { bookingId: { in: bookingIds } },
          select: { id: true },
        });
        await db.payment.deleteMany({ where: { bookingId: { in: bookingIds } } });
        await db.booking.deleteMany({ where: { id: { in: bookingIds } } });
        await db.smsDelivery.deleteMany({
          where: { reference: { in: reminders.map((r) => `reminder:${r.id}`) } },
        });
        bookingIds.length = 0;
      }
      await db.smsDelivery.deleteMany({ where: { reference: { startsWith: receiptPrefix } } });
    });
    afterAll(async () => {
      try {
        if (userId) {
          await db.venue.deleteMany({ where: { id: venueId } });
          await db.user.deleteMany({ where: { id: userId } });
        }
      } finally {
        await db.$disconnect();
        vi.unstubAllEnvs();
      }
    });

    async function booking() {
      const row = await db.booking.create({
        data: {
          userId,
          venueId,
          originalSlotId: randomUUID(),
          courtName: 'Test court',
          startsAt,
          endsAt: new Date(+startsAt + 3_600_000),
          status: 'CONFIRMED',
          confirmedAt: new Date(+now - 3_600_000),
          total: 200_000,
          courtTotal: 200_000,
          equipmentTotal: 0,
          advance: 16_000,
          remaining: 184_000,
          commission: 16_000,
          code: randomUUID(),
          idempotencyKey: randomUUID(),
          requestHash: 'test',
          expiresAt: new Date(+now - 60_000),
        },
      });
      bookingIds.push(row.id);
      await db.payment.create({
        data: {
          bookingId: row.id,
          amount: row.advance,
          status: 'VERIFIED',
          providerReference: randomUUID(),
          verifiedAt: new Date(+now - 3_600_000),
        },
      });
      return row;
    }
    async function reminder(bookingId: string) {
      return db.smsReminder.create({
        data: { bookingId, startsAt, dueAt: now, nextAttemptAt: now },
      });
    }

    it('allows only one of two backend instances to submit the same reminder', async () => {
      const b = await booking();
      const row = await reminder(b.id);
      provider.sendTransactional.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return { status: 'queued', messageId: randomUUID() };
      });
      await Promise.all([service().process(row.id, now), service().process(row.id, now)]);
      expect(provider.sendTransactional).toHaveBeenCalledTimes(1);
      const result = await db.smsReminder.findUniqueOrThrow({
        where: { id: row.id },
        include: { delivery: true },
      });
      expect(result.status).toBe('ACCEPTED');
      expect(result.attempts).toBe(1);
      expect(result.delivery?.status).toBe('QUEUED');
      expect(result.delivery?.messageId).toBeTruthy();
      await service().process(row.id, now);
      expect(provider.sendTransactional).toHaveBeenCalledTimes(1);
    });

    it('suppresses cancellation committed before dispatch', async () => {
      const b = await booking();
      const row = await reminder(b.id);
      await db.booking.update({ where: { id: b.id }, data: { status: 'CANCELLED' } });
      await service().process(row.id, now);
      expect(provider.sendTransactional).not.toHaveBeenCalled();
      expect((await db.smsReminder.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
        'SKIPPED',
      );
    });

    it('invalidates the previous start snapshot and schedules a new rescheduled start', async () => {
      const b = await booking();
      const old = await reminder(b.id);
      const nextStart = new Date(+startsAt + 3_600_000);
      await db.booking.update({
        where: { id: b.id },
        data: { startsAt: nextStart, endsAt: new Date(+nextStart + 3_600_000) },
      });
      await service().reconcile(now);
      const rows = await db.smsReminder.findMany({ where: { bookingId: b.id } });
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.id === old.id)?.lastErrorCode).toBe('BOOKING_RESCHEDULED');
      expect(rows.find((r) => +r.startsAt === +nextStart)?.dueAt).toEqual(reminderDueAt(nextStart));
      await service().process(old.id, now);
      expect(provider.sendTransactional).not.toHaveBeenCalled();
    });

    it('skips bookings confirmed inside the 20-minute window', async () => {
      const b = await booking();
      await db.booking.update({ where: { id: b.id }, data: { confirmedAt: new Date(+now + 1) } });
      await service().reconcile(now);
      const row = await db.smsReminder.findUniqueOrThrow({
        where: { bookingId_startsAt: { bookingId: b.id, startsAt } },
      });
      expect(row.status).toBe('SKIPPED');
      expect(row.lastErrorCode).toBe('CONFIRMED_INSIDE_REMINDER_WINDOW');
      await service().process(row.id, now);
      expect(provider.sendTransactional).not.toHaveBeenCalled();
    });

    it('recovers pending work after restart but never replays a crashed in-flight send', async () => {
      const b = await booking();
      const row = await reminder(b.id);
      const restarted = service();
      await restarted.reconcile(now);
      await restarted.process(row.id, now);
      expect(provider.sendTransactional).toHaveBeenCalledTimes(1);
      await db.smsReminder.update({
        where: { id: row.id },
        data: { status: 'DISPATCHING', leaseUntil: new Date(+now - 1), claimToken: randomUUID() },
      });
      await service().reconcile(now);
      await service().process(row.id, now);
      expect(provider.sendTransactional).toHaveBeenCalledTimes(1);
      expect((await db.smsReminder.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
        'UNKNOWN',
      );
    });

    it('retries an explicitly rejected rate limit and preserves provider IDs', async () => {
      const b = await booking();
      const row = await reminder(b.id);
      provider.sendTransactional.mockRejectedValueOnce(
        new NestSmsError('RATE_LIMIT_EXCEEDED', true, false, 30),
      );
      await service().process(row.id, now);
      const retry = await db.smsReminder.findUniqueOrThrow({ where: { id: row.id } });
      expect(retry.status).toBe('PENDING');
      expect(+retry.nextAttemptAt).toBeGreaterThanOrEqual(+now + 30_000);
      await service().process(row.id, retry.nextAttemptAt);
      const done = await db.smsReminder.findUniqueOrThrow({
        where: { id: row.id },
        include: { delivery: true },
      });
      expect(done.status).toBe('ACCEPTED');
      expect(done.delivery?.batchId).toBeTruthy();
      expect(provider.sendTransactional).toHaveBeenCalledTimes(2);
    });

    it('does not replay an ambiguous provider timeout', async () => {
      const b = await booking();
      const row = await reminder(b.id);
      provider.sendTransactional.mockRejectedValueOnce(
        new NestSmsError('SEND_TIMEOUT', false, true),
      );
      await service().process(row.id, now);
      await service().reconcile(now);
      await service().process(row.id, new Date(+now + 60_000));
      expect(provider.sendTransactional).toHaveBeenCalledTimes(1);
      expect((await db.smsReminder.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
        'UNKNOWN',
      );
    });

    it('leases delivery-status polling once across instances and expires old receipts without resending', async () => {
      const trackingTime = new Date();
      const messageId = randomUUID();
      const active = await db.smsDelivery.create({
        data: {
          reference: `${receiptPrefix}active`,
          purpose: 'OTP',
          messageId,
          nextStatusAt: new Date(+trackingTime - 1000),
          expiresAt: new Date(+trackingTime + 3_600_000),
        },
      });
      const expired = await db.smsDelivery.create({
        data: {
          reference: `${receiptPrefix}expired`,
          purpose: 'OTP',
          messageId: randomUUID(),
          nextStatusAt: new Date(+trackingTime - 1000),
          expiresAt: new Date(+trackingTime - 1),
        },
      });
      provider.status.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return { status: 'delivered' };
      });
      await Promise.all([
        new SmsDeliveryWorker(db, provider as unknown as NestSmsService).poll(),
        new SmsDeliveryWorker(db, provider as unknown as NestSmsService).poll(),
      ]);
      expect(provider.status).toHaveBeenCalledTimes(1);
      expect(provider.status).toHaveBeenCalledWith(messageId);
      expect((await db.smsDelivery.findUniqueOrThrow({ where: { id: active.id } })).status).toBe(
        'DELIVERED',
      );
      expect((await db.smsDelivery.findUniqueOrThrow({ where: { id: expired.id } })).status).toBe(
        'UNKNOWN',
      );
      expect(provider.sendTransactional).not.toHaveBeenCalled();
    });
  },
);
