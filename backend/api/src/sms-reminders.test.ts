import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { Database } from './core';
import { NestSmsError, NestSmsService } from './nestsms';
import {
  bookingReminderMessage,
  reminderDueAt,
  reminderIneligibility,
  SmsReminderWorker,
} from './sms-reminders';

const startsAt = new Date('2026-10-23T06:15:00.000Z'); // Noon in Kathmandu.
const due = new Date('2026-10-23T05:55:00.000Z'); // 11:40 AM in Kathmandu.
type Booking = Prisma.BookingGetPayload<{ include: { user: true; venue: true; payment: true } }>;
const fixture = () =>
  ({
    id: randomUUID(),
    status: 'CONFIRMED',
    startsAt,
    confirmedAt: new Date('2026-10-23T05:00:00Z'),
    user: { phone: '+9779800000000', name: 'Test Player' },
    venue: { name: 'Test Arena' },
    code: 'PRIVATE-ENTRY-CREDENTIAL',
    payment: {
      status: 'VERIFIED',
      provider: 'esewa',
      providerReference: 'verified-reference',
      verifiedAt: new Date('2026-10-23T05:00:00Z'),
    },
  }) as Booking;

function fakeWorker() {
  const booking = fixture();
  const row = {
    id: randomUUID(),
    bookingId: booking.id,
    startsAt,
    dueAt: due,
    nextAttemptAt: due,
    status: 'PENDING',
    attempts: 0,
    claimToken: null as string | null,
    leaseUntil: null as Date | null,
    deliveryId: null as string | null,
    lastErrorCode: null as string | null,
  };
  const sms = {
    sendTransactional: vi.fn().mockResolvedValue({ status: 'queued', messageId: randomUUID() }),
  };
  const db = {
    booking: {
      findUnique: vi.fn().mockImplementation(async () => booking),
      findMany: vi.fn().mockResolvedValue([]),
    },
    smsReminder: {
      findUnique: vi.fn().mockImplementation(async () => ({ ...row })),
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      upsert: vi.fn(),
      updateMany: vi.fn().mockImplementation(async ({ where, data }) => {
        if (
          (where.id && where.id !== row.id) ||
          (where.status && where.status !== row.status) ||
          (where.claimToken && where.claimToken !== row.claimToken)
        )
          return { count: 0 };
        if (where.leaseUntil && (!row.leaseUntil || row.leaseUntil > where.leaseUntil.lte))
          return { count: 0 };
        if (where.dueAt && !(row.dueAt < where.dueAt.lt)) return { count: 0 };
        const { attempts, ...rest } = data;
        Object.assign(row, rest);
        if (attempts?.increment) row.attempts += attempts.increment;
        return { count: 1 };
      }),
    },
    smsDelivery: { upsert: vi.fn().mockResolvedValue({ id: randomUUID() }) },
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (fn) => fn(db));
  const worker = new SmsReminderWorker(db as unknown as Database, sms as unknown as NestSmsService);
  return { worker, row, booking, sms, db };
}

beforeEach(() => {
  vi.stubEnv('SMS_MODE', 'nestsms');
  vi.stubEnv('SMS_REMINDERS_ENABLED', 'true');
  vi.stubEnv('NESTSMS_API_KEY', 'unit-test-provider-replaced');
});
afterEach(() => vi.unstubAllEnvs());

describe('20-minute SMS reminder policy', () => {
  it('calculates noon Kathmandu reminder as 11:40 AM independent of host timezone', () => {
    expect(reminderDueAt(startsAt)).toEqual(due);
    expect(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kathmandu',
        hour: '2-digit',
        minute: '2-digit',
      }).format(due),
    ).toBe('11:40');
    const message = bookingReminderMessage(fixture());
    expect(message).toContain('12:00 PM Nepal time');
    expect(message).not.toContain('PRIVATE-ENTRY-CREDENTIAL');
  });
  it('requires confirmed, verified, non-simulated bookings and eligible Nepal mobile numbers', () => {
    const booking = fixture();
    expect(reminderIneligibility(booking, startsAt, due)).toBeNull();
    booking.status = 'CANCELLED';
    expect(reminderIneligibility(booking, startsAt, due)).toBe('BOOKING_NOT_CONFIRMED');
    booking.status = 'CONFIRMED';
    booking.payment!.providerReference = 'DEV-test';
    expect(reminderIneligibility(booking, startsAt, due)).toBe('PAYMENT_NOT_VERIFIED');
    booking.payment!.providerReference = 'real-verification';
    booking.user.phone = 'test-user';
    expect(reminderIneligibility(booking, startsAt, due)).toBe('PHONE_INELIGIBLE');
  });
  it('skips late confirmations, stale reminders and rescheduled start snapshots', () => {
    const booking = fixture();
    booking.confirmedAt = new Date(+due + 1);
    expect(reminderIneligibility(booking, startsAt, due)).toBe('CONFIRMED_INSIDE_REMINDER_WINDOW');
    booking.confirmedAt = new Date(+due - 1);
    expect(reminderIneligibility(booking, startsAt, new Date(+due + 300_001))).toBe(
      'REMINDER_TOO_LATE',
    );
    expect(reminderIneligibility(booking, new Date(+startsAt - 3600_000), due)).toBe(
      'BOOKING_RESCHEDULED',
    );
  });
});

describe('SMS dispatch safety', () => {
  it('requires the explicit reminder feature flag', async () => {
    const { worker, sms } = fakeWorker();
    vi.stubEnv('SMS_REMINDERS_ENABLED', 'false');
    await worker.process(randomUUID(), due);
    expect(sms.sendTransactional).not.toHaveBeenCalled();
  });
  it('does not send early, and records a provider acceptance separately from delivery', async () => {
    const { worker, row, sms, db } = fakeWorker();
    await worker.process(row.id, new Date(+due - 1));
    expect(sms.sendTransactional).not.toHaveBeenCalled();
    await worker.process(row.id, due);
    expect(sms.sendTransactional).toHaveBeenCalledTimes(1);
    expect(row.status).toBe('ACCEPTED');
    expect(db.smsDelivery.upsert.mock.calls[0]![0].create.status).toBe('QUEUED');
    expect(db.smsDelivery.upsert.mock.calls[0]![0].create).not.toHaveProperty('jobId');
    await worker.process(row.id, due);
    expect(sms.sendTransactional).toHaveBeenCalledTimes(1);
  });
  it('allows only one claim under concurrent worker calls', async () => {
    const { worker, row, sms } = fakeWorker();
    await Promise.all([worker.process(row.id, due), worker.process(row.id, due)]);
    expect(sms.sendTransactional).toHaveBeenCalledTimes(1);
  });
  it('blocks cancellation and rescheduling before the claim', async () => {
    for (const change of ['cancel', 'reschedule']) {
      const { worker, row, booking, sms } = fakeWorker();
      if (change === 'cancel') booking.status = 'CANCELLED';
      else booking.startsAt = new Date(+startsAt + 3600_000);
      await worker.process(row.id, due);
      expect(row.status).toBe('SKIPPED');
      expect(sms.sendTransactional).not.toHaveBeenCalled();
    }
  });
  it('rechecks cancellation immediately before provider I/O', async () => {
    const { worker, row, booking, sms, db } = fakeWorker();
    db.booking.findUnique
      .mockResolvedValueOnce(booking)
      .mockResolvedValueOnce({ ...booking, status: 'CANCELLED' });
    await worker.process(row.id, due);
    expect(row.status).toBe('SKIPPED');
    expect(sms.sendTransactional).not.toHaveBeenCalled();
  });
  it('never retries ambiguous timeout or process-crash outcomes', async () => {
    const { worker, row, sms } = fakeWorker();
    sms.sendTransactional.mockRejectedValue(new NestSmsError('SEND_TIMEOUT', false, true));
    await worker.process(row.id, due);
    expect(row.status).toBe('UNKNOWN');
    await worker.process(row.id, new Date(+due + 60_000));
    expect(sms.sendTransactional).toHaveBeenCalledTimes(1);
    row.status = 'DISPATCHING';
    row.leaseUntil = new Date(+due - 1);
    await worker.reconcile(due);
    expect(row.status).toBe('UNKNOWN');
    expect(row.lastErrorCode).toBe('DISPATCH_OUTCOME_UNKNOWN');
  });
  it('does not send a stale reminder after a slow final database check', async () => {
    const { worker, row, booking, sms, db } = fakeWorker();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(+due);
    db.booking.findUnique.mockResolvedValueOnce(booking).mockImplementationOnce(async () => {
      clock.mockReturnValue(+due + 300_001);
      return booking;
    });
    try {
      await worker.process(row.id, due);
      expect(row.status).toBe('SKIPPED');
      expect(row.lastErrorCode).toBe('REMINDER_TOO_LATE');
      expect(sms.sendTransactional).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });
  it('retries only a definitively rejected rate limit with a future bounded backoff', async () => {
    const { worker, row, sms } = fakeWorker();
    sms.sendTransactional.mockRejectedValueOnce(
      new NestSmsError('RATE_LIMIT_EXCEEDED', true, false, 30),
    );
    await worker.process(row.id, due);
    expect(row.status).toBe('PENDING');
    expect(+row.nextAttemptAt).toBeGreaterThanOrEqual(+due + 30_000);
    expect(+row.nextAttemptAt).toBeLessThanOrEqual(+due + 300_000);
    await worker.process(row.id, row.nextAttemptAt);
    expect(row.status).toBe('ACCEPTED');
    expect(sms.sendTransactional).toHaveBeenCalledTimes(2);
  });
  it('does not automatically retry rejected authentication or insufficient-balance failures', async () => {
    for (const code of ['INVALID_API_KEY', 'INSUFFICIENT_BALANCE']) {
      const { worker, row, sms } = fakeWorker();
      sms.sendTransactional.mockRejectedValue(new NestSmsError(code));
      await worker.process(row.id, due);
      expect(row.status).toBe('FAILED');
      expect(row.lastErrorCode).toBe(code);
    }
  });
  it('does not shorten a provider rate-limit delay to fit the reminder window', async () => {
    const { worker, row, sms } = fakeWorker();
    sms.sendTransactional.mockRejectedValueOnce(new NestSmsError('RATE_LIMIT_EXCEEDED', true, false, 3600));
    await worker.process(row.id, due);
    expect(row.status).toBe('FAILED');
    expect(sms.sendTransactional).toHaveBeenCalledTimes(1);
  });
  it('does not resend when the provider accepted but receipt persistence failed', async () => {
    const { worker, row, sms, db } = fakeWorker();
    db.smsDelivery.upsert.mockRejectedValue(new Error('database unavailable'));
    await worker.process(row.id, due);
    expect(row.status).toBe('UNKNOWN');
    await worker.process(row.id, new Date(+due + 60_000));
    expect(sms.sendTransactional).toHaveBeenCalledTimes(1);
  });
});
