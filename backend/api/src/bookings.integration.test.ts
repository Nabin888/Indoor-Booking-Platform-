import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomInt, randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { Database } from './core';
import { CatalogService } from './catalog';
import { BookingService } from './bookings';
import { EsewaProvider, PaymentService } from './payments';
import { OwnerController } from './owner';
describe.skipIf(process.env.RUN_INTEGRATION !== 'true')(
  'PostgreSQL and Redis booking integration',
  () => {
    const db = new Database();
    const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
      lazyConnect: true,
    });
    const catalog = new CatalogService(db);
    const bookings = new BookingService(db, redis, catalog);
    const payments = new PaymentService(db, bookings, new EsewaProvider());
    const ownerWorkspace = new OwnerController(db, bookings, catalog);
    const playerPhone = `+97798${String(randomInt(100000000)).padStart(8, '0')}`;
    const venueId = `test-${randomUUID()}`;
    const sportId = `sport-${randomUUID()}`;
    let userId = '';
    let otherId = '';
    let court1 = '';
    let court2 = '';
    beforeAll(async () => {
      process.env.COMMISSION_BPS = '800';
      process.env.PAYMENT_MODE = 'development';
      process.env.ADVANCE_BPS = '1000';
      process.env.QR_SECRET = 'integration-only-qr-secret-not-for-deploy';
      process.env.PUBLIC_API_URL = 'http://localhost:3001';
      await db.$connect();
      await redis.connect();
      const owner = await db.user.create({
        data: { phone: `test-${randomUUID()}`, name: 'Integration owner', role: 'VENUE_OWNER' },
      });
      userId = owner.id;
      otherId = (
        await db.user.create({
          data: { phone: playerPhone, name: 'Integration player' },
        })
      ).id;
      await db.sport.create({
        data: { id: sportId, name: 'Test sport', icon: 'football-outline' },
      });
      await db.venue.create({
        data: {
          id: venueId,
          name: 'Test arena',
          ownerId: userId,
          location: 'Test',
          city: 'Test',
          latitude: 0,
          longitude: 0,
          image: '',
          amenities: [],
          cancellationHours: 24,
          status: 'APPROVED',
        },
      });
      court1 = `${venueId}-a`;
      court2 = `${venueId}-b`;
      for (const id of [court1, court2])
        await db.court.create({
          data: { id, name: id, venueId, sportId, format: 'test', basePrice: 200000 },
        });
      await db.equipment.create({
        data: {
          id: `${venueId}-gear`,
          venueId,
          name: 'Test ball',
          detail: '',
          price: 10000,
          stock: 1,
          sizes: [],
        },
      });
    }, 20000);
    async function slot(courtId: string, day: number) {
      const startsAt = new Date(Date.now() + day * 86400000);
      return db.slot.create({
        data: { courtId, startsAt, endsAt: new Date(startsAt.getTime() + 3600000), price: 200000 },
      });
    }
    it('allows only one concurrent claim and supports idempotent retries', async () => {
      const s = await slot(court1, 2);
      const keys = [randomUUID(), randomUUID()];
      const results = await Promise.allSettled(
        keys.map((key) => bookings.create(userId, { slotId: s.id, equipment: [] }, key)),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const winner = results.findIndex((r) => r.status === 'fulfilled');
      const result = results[winner];
      if (result?.status !== 'fulfilled') throw new Error('No winning claim');
      expect(
        (await bookings.create(userId, { slotId: s.id, equipment: [] }, keys[winner]!)).id,
      ).toBe(result.value.id);
      expect(await db.booking.count({ where: { slotId: s.id } })).toBe(1);
      await expect(bookings.get(result.value.id, otherId)).rejects.toThrow('another player');
    });
    it('releases an expired claim while retaining its history', async () => {
      const s = await slot(court1, 3);
      const first = await bookings.create(userId, { slotId: s.id, equipment: [] }, randomUUID());
      await db.booking.update({ where: { id: first.id }, data: { expiresAt: new Date(0) } });
      await catalog.expire();
      const second = await bookings.create(otherId, { slotId: s.id, equipment: [] }, randomUUID());
      expect(second.id).not.toBe(first.id);
      expect(await db.booking.count({ where: { originalSlotId: s.id } })).toBe(2);
    });
    it('serializes inventory reservations across different courts', async () => {
      const a = await slot(court1, 4);
      const b = await db.slot.create({
        data: { courtId: court2, startsAt: a.startsAt, endsAt: a.endsAt, price: 200000 },
      });
      const results = await Promise.allSettled(
        [a, b].map((s) =>
          bookings.create(
            userId,
            { slotId: s.id, equipment: [{ equipmentId: `${venueId}-gear`, quantity: 1 }] },
            randomUUID(),
          ),
        ),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });
    it('confirms once and writes exactly one commission entry', async () => {
      const s = await slot(court1, 5);
      const b = await bookings.create(userId, { slotId: s.id, equipment: [] }, randomUUID());
      await payments.intent(b.id, userId);
      const confirmed = await payments.confirm(b.id, `test-${b.id}`);
      await payments.confirm(b.id, `test-${b.id}`);
      expect(confirmed.status).toBe('CONFIRMED');
      expect(confirmed.advance).toBe(20000);
      expect(confirmed.remaining).toBe(180000);
      expect(confirmed.qrToken).toBeTruthy();
      const ledger = await db.commissionEntry.findMany({ where: { bookingId: b.id } });
      expect(ledger).toHaveLength(1);
      expect(ledger[0]?.amount).toBe(16000);
    });
    async function hours(day: number) {
      const start = new Date(Date.now() + day * 86400000);
      // Stable same-day Kathmandu morning, independent of test runner's local time.
      start.setUTCHours(1, 15, 0, 0);
      return Promise.all(
        [120000, 150000, 160000].map((price, i) =>
          db.slot.create({
            data: {
              courtId: court1,
              startsAt: new Date(+start + i * 3600000),
              endsAt: new Date(+start + (i + 1) * 3600000),
              price,
            },
          }),
        ),
      );
    }
    it('records separated mixed-price hours without reserving the gap, and releases every hour on cancellation', async () => {
      process.env.ADVANCE_BPS = '800';
      const [a, gap, b] = await hours(8);
      const booking = await bookings.create(
        userId,
        { slotId: a!.id, slotIds: [a!.id, b!.id], equipment: [] },
        randomUUID(),
      );
      expect(booking.timeSlots).toHaveLength(2);
      expect(booking.total).toBe(280000);
      expect(booking.advance).toBe(22400);
      expect(booking.remaining).toBe(257600);
      await expect(
        bookings.create(otherId, { slotId: b!.id, equipment: [] }, randomUUID()),
      ).rejects.toThrow('available');
      const other = await bookings.create(
        otherId,
        { slotId: gap!.id, equipment: [] },
        randomUUID(),
      );
      expect(other.id).not.toBe(booking.id);
      await bookings.cancel(booking.id, userId);
      expect(
        await db.bookingHour.count({ where: { bookingId: booking.id, slotId: { not: null } } }),
      ).toBe(0);
      expect(await db.bookingHour.count({ where: { bookingId: booking.id } })).toBe(2);
      await expect(
        bookings.create(otherId, { slotId: b!.id, equipment: [] }, randomUUID()),
      ).resolves.toHaveProperty('status', 'PAYMENT_PENDING');
    });
    it('serializes overlapping selections whose first hours differ', async () => {
      const [a, b, c] = await hours(9);
      const results = await Promise.allSettled([
        bookings.create(
          userId,
          { slotId: a!.id, slotIds: [a!.id, b!.id], equipment: [] },
          randomUUID(),
        ),
        bookings.create(
          otherId,
          { slotId: b!.id, slotIds: [b!.id, c!.id], equipment: [] },
          randomUUID(),
        ),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });
    it('does not confirm an expired multi-hour hold after a late verified payment', async () => {
      const [a, b] = await hours(10);
      const booking = await bookings.create(
        userId,
        { slotId: a!.id, slotIds: [a!.id, b!.id], equipment: [] },
        randomUUID(),
      );
      await payments.intent(booking.id, userId);
      await db.booking.update({ where: { id: booking.id }, data: { expiresAt: new Date(0) } });
      const result = await payments.confirm(booking.id, `late-${booking.id}`);
      expect(result.status).toBe('REFUND_PENDING');
      expect(result.qrToken).toBeUndefined();
      expect(
        await db.bookingHour.count({ where: { bookingId: booking.id, slotId: { not: null } } }),
      ).toBe(0);
      expect(await db.commissionEntry.count({ where: { bookingId: booking.id } })).toBe(0);
    });
    it('confirms a native SDK payment only after server verification and keeps retries idempotent', async () => {
      const [a, b] = await hours(11);
      const booking = await bookings.create(
        userId,
        { slotId: a!.id, slotIds: [a!.id, b!.id], equipment: [] },
        randomUUID(),
      );
      vi.stubEnv('PAYMENT_MODE', 'esewa');
      vi.stubEnv('ESEWA_ENV', 'uat');
      vi.stubEnv('ESEWA_SDK_CLIENT_ID', 'sdk-test-client');
      vi.stubEnv('ESEWA_SDK_SECRET', 'sdk-test-secret');
      vi.stubEnv('ESEWA_VERIFY_MERCHANT_ID', 'server-test-client');
      vi.stubEnv('ESEWA_VERIFY_MERCHANT_SECRET', 'server-test-secret');
      try {
        await expect(payments.nativeIntent(booking.id, otherId)).rejects.toThrow('another player');
        const intent = await payments.nativeIntent(booking.id, userId);
        expect(intent.amount).toBe('216.00');
        expect((await payments.nativeIntent(booking.id, userId)).productId).toBe(intent.productId);
        expect((await bookings.get(booking.id, userId)).status).toBe('PAYMENT_PENDING');
        const response = (amount: string) => [
          {
            productId: intent.productId,
            totalAmount: amount,
            code: '00',
            transactionDetails: { referenceId: 'NATIVE-INTEGRATION', status: 'COMPLETE' },
          },
        ];
        vi.stubGlobal(
          'fetch',
          vi.fn().mockResolvedValue({ ok: true, json: async () => response('1.00') }),
        );
        await expect(payments.verify(booking.id, userId, 'NATIVE-INTEGRATION')).rejects.toThrow(
          'do not match',
        );
        expect((await bookings.get(booking.id, userId)).status).toBe('PAYMENT_PENDING');
        vi.stubGlobal(
          'fetch',
          vi.fn().mockResolvedValue({ ok: true, json: async () => response('216.00') }),
        );
        const confirmed = await payments.verify(booking.id, userId, 'NATIVE-INTEGRATION');
        expect(confirmed.status).toBe('CONFIRMED');
        expect(confirmed.timeSlots).toHaveLength(2);
        expect(confirmed.advance).toBe(21600);
        await payments.verify(booking.id, userId, 'NATIVE-INTEGRATION');
        expect(await db.commissionEntry.count({ where: { bookingId: booking.id } })).toBe(1);
      } finally {
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
      }
    });
    it('records a full cash payment once, with 8% commission on court revenue only', async () => {
      const s = await slot(court1, 6);
      const request = { user: { id: userId, role: 'VENUE_OWNER' as const, sessionId: 'test' } };
      const input = {
        slotId: s.id,
        phone: playerPhone,
        name: 'Integration player',
        equipment: [{ equipmentId: `${venueId}-gear`, quantity: 1 }],
      };
      const key = randomUUID();
      const first = await ownerWorkspace.walkIn(request, input, key);
      const retry = await ownerWorkspace.walkIn(request, input, key);
      expect(retry.data.id).toBe(first.data.id);
      expect(first.data.status).toBe('CONFIRMED');
      expect(first.data.source).toBe('WALK_IN');
      expect(first.data.total).toBe(210000);
      expect(first.data.advance).toBe(210000);
      expect(first.data.remaining).toBe(0);
      expect(first.data.qrToken).toBeTruthy();
      const payment = await db.payment.findUniqueOrThrow({ where: { bookingId: first.data.id } });
      expect(payment.provider).toBe('cash');
      expect(payment.status).toBe('VERIFIED');
      expect(payment.amount).toBe(210000);
      const ledger = await db.commissionEntry.findMany({ where: { bookingId: first.data.id } });
      expect(ledger).toHaveLength(1);
      expect(ledger[0]?.amount).toBe(16000);
      expect(ledger[0]?.venueSettlement).toBe(194000);
      expect(
        await db.auditEvent.count({
          where: {
            entityId: first.data.id,
            action: 'owner.cash_booking_recorded',
            actorId: userId,
          },
        }),
      ).toBe(1);
    });
    afterAll(async () => {
      const ids = (await db.booking.findMany({ where: { venueId }, select: { id: true } })).map(
        (b) => b.id,
      );
      await db.bookingEquipment.deleteMany({ where: { bookingId: { in: ids } } });
      await db.commissionEntry.deleteMany({ where: { bookingId: { in: ids } } });
      await db.payment.deleteMany({ where: { bookingId: { in: ids } } });
      await db.booking.deleteMany({ where: { venueId } });
      await db.notification.deleteMany({ where: { userId: { in: [userId, otherId] } } });
      // The audit log is append-only; isolated test cleanup opts in explicitly.
      await db.$transaction([
        db.$executeRaw`SET LOCAL kheldim.audit_purge = 'on'`,
        db.auditEvent.deleteMany({ where: { entityId: { in: ids } } }),
      ]);
      await db.slot.deleteMany({ where: { courtId: { in: [court1, court2] } } });
      await db.court.deleteMany({ where: { venueId } });
      await db.equipment.deleteMany({ where: { venueId } });
      await db.venue.deleteMany({ where: { id: venueId } });
      await db.sport.deleteMany({ where: { id: sportId } });
      await db.user.deleteMany({ where: { id: { in: [userId, otherId] } } });
      await redis.quit();
      await db.$disconnect();
    });
  },
);
