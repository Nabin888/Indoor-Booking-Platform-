import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { nepalDate } from '@kheldim/domain';
import { Database } from './core';
import { BookingService } from './bookings';
import { CatalogService } from './catalog';
import { OwnerPosService } from './owner-pos';
import type { SlotPlanner } from './admin/venues';

// Opt-in like the other integration suites; isolated test database only.
describe.skipIf(process.env.RUN_INTEGRATION !== 'true')('PostgreSQL owner POS integration', () => {
  const db = new Database();
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', { lazyConnect: true });
  const tag = randomUUID().slice(0, 8);
  const venueId = `pos-${tag}`;
  const sportId = `pos-sport-${tag}`;
  const users: string[] = [];
  let pos: OwnerPosService;
  let ownerId = '';
  let cashierId = '';
  let strangerId = '';
  let courtId = '';
  const slotIds: string[] = [];
  // Hours start tomorrow 10:00 Nepal time so they are bookable and not yet played.
  const tomorrow = nepalDate(new Date(Date.now() + 86400000));

  beforeAll(async () => {
    if (process.env.NODE_ENV === 'production')
      throw new Error('Integration tests cannot run in production');
    vi.stubEnv('COMMISSION_BPS', '800');
    vi.stubEnv('ADVANCE_BPS', '1000');
    vi.stubEnv('QR_SECRET', 'integration-only-qr-secret-not-for-deploy');
    await db.$connect();
    await redis.connect();
    const make = async (name: string, role: 'PLAYER' | 'VENUE_OWNER' = 'PLAYER') => {
      const u = await db.user.create({ data: { phone: `pos-${randomUUID()}`, name, role } });
      users.push(u.id);
      return u.id;
    };
    ownerId = await make('POS owner', 'VENUE_OWNER');
    cashierId = await make('POS cashier');
    strangerId = await make('Other owner', 'VENUE_OWNER');
    await db.sport.create({ data: { id: sportId, name: 'POS sport', icon: 'football-outline' } });
    await db.venue.create({
      data: {
        id: venueId,
        name: 'POS arena',
        ownerId,
        location: 'Test',
        city: 'Test',
        latitude: 27.7,
        longitude: 85.3,
        image: '',
        amenities: [],
        status: 'APPROVED',
        openingHour: 6,
        closingHour: 22,
      },
    });
    courtId = `${venueId}-c1`;
    await db.court.create({
      data: { id: courtId, name: 'Court A', venueId, sportId, format: '5A', basePrice: 150000 },
    });
    for (const hour of [10, 11, 12, 13]) {
      const startsAt = new Date(`${tomorrow}T${hour}:00:00+05:45`);
      slotIds.push(
        (
          await db.slot.create({
            data: {
              courtId,
              startsAt,
              endsAt: new Date(startsAt.getTime() + 3600000),
              price: 150000,
            },
          })
        ).id,
      );
    }
    await db.venueStaff.create({
      data: { venueId, userId: cashierId, role: 'CASHIER', addedById: ownerId },
    });
    pos = new OwnerPosService(db, new BookingService(db, redis, new CatalogService(db)), {
      plan: vi.fn(),
    } as unknown as SlotPlanner);
  }, 30000);

  afterAll(async () => {
    try {
      const ids = (await db.booking.findMany({ where: { venueId }, select: { id: true } })).map(
        (b) => b.id,
      );
      const customers = await db.user.findMany({
        where: { phone: { in: ['+9779811111111', '+9779822222222'] } },
        select: { id: true },
      });
      const everyone = [...users, ...customers.map((c) => c.id)];
      await db.venuePayment.deleteMany({ where: { venueId } });
      await db.commissionEntry.deleteMany({ where: { bookingId: { in: ids } } });
      await db.notification.deleteMany({ where: { userId: { in: everyone } } });
      await db.booking.deleteMany({ where: { venueId } });
      await db.slot.deleteMany({ where: { courtId } });
      await db.court.deleteMany({ where: { venueId } });
      await db.venueStaff.deleteMany({ where: { venueId } });
      await db.venue.deleteMany({ where: { id: venueId } });
      await db.sport.deleteMany({ where: { id: sportId } });
      await db.user.deleteMany({ where: { id: { in: everyone } } });
      await db.$transaction([
        db.$executeRaw`SET LOCAL kheldim.audit_purge = 'on'`,
        db.auditEvent.deleteMany({
          where: {
            OR: [{ actorId: { in: users } }, { entityId: { in: [...ids, venueId, courtId] } }],
          },
        }),
      ]);
    } finally {
      vi.unstubAllEnvs();
      await redis.quit();
      await db.$disconnect();
    }
  }, 30000);

  it('limits venue access by ownership and staff role', async () => {
    await expect(pos.access(strangerId, venueId, 'CASHIER')).rejects.toThrow(/do not have access/);
    await expect(pos.access(cashierId, venueId, 'CASHIER')).resolves.toMatchObject({
      role: 'CASHIER',
    });
    await expect(pos.access(cashierId, venueId, 'MANAGER')).rejects.toThrow(/role/);
    await expect(pos.updateCourt(cashierId, courtId, { basePrice: 100000 })).rejects.toThrow(
      /role/,
    );
    expect((await pos.workspaces(cashierId)).map((w) => [w.id, w.role])).toEqual([
      [venueId, 'CASHIER'],
    ]);
  });

  it('records a walk-in with a partial payment, then collects the balance', async () => {
    const booking = await pos.counterBooking(
      cashierId,
      venueId,
      {
        slotIds: [slotIds[0]!, slotIds[1]!],
        customerName: 'Walk-in Ram',
        customerPhone: '+9779811111111',
        channel: 'WALK_IN',
        equipment: [],
        paidNow: 100000,
        method: 'CASH',
      },
      randomUUID(),
    );
    expect(booking).toMatchObject({
      channel: 'WALK_IN',
      status: 'CONFIRMED',
      total: 300000,
      paid: 100000,
      outstanding: 200000,
      paymentState: 'PARTIAL',
    });
    await expect(
      pos.collect(cashierId, booking.id, { amount: 300000, method: 'CASH' }),
    ).rejects.toThrow(/due/);
    const settled = await pos.collect(cashierId, booking.id, {
      amount: 200000,
      method: 'ESEWA_QR',
    });
    expect(settled).toMatchObject({ paid: 300000, outstanding: 0, paymentState: 'PAID' });
    expect(settled.payments.map((p) => p.method)).toEqual(['CASH', 'ESEWA_QR']);
  });

  it('records an unpaid phone booking and shows it on the dashboard and calendar', async () => {
    const phone = await pos.counterBooking(
      ownerId,
      venueId,
      {
        slotIds: [slotIds[2]!],
        customerName: 'Phone Sita',
        customerPhone: '+9779822222222',
        channel: 'PHONE',
        equipment: [],
        paidNow: 0,
        method: 'CASH',
      },
      randomUUID(),
    );
    expect(phone).toMatchObject({ channel: 'PHONE', paymentState: 'UNPAID', outstanding: 150000 });
    const dash = await pos.dashboard(venueId, tomorrow);
    expect(dash.kpis).toMatchObject({
      todaysBookings: 2,
      outstanding: 150000,
      availableCourtHours: 1,
      totalCourts: 1,
    });
    expect(dash.kpis.occupancy).toBeCloseTo(3 / 4);
    expect(dash.sources).toEqual([
      { channel: 'APP', count: 0 },
      { channel: 'WALK_IN', count: 1 },
      { channel: 'PHONE', count: 1 },
    ]);
    expect(dash.attention.balances).toEqual({ count: 1, total: 150000 });
    const calendar = await pos.calendar(venueId, tomorrow);
    expect(calendar[0]!.slots.map((s) => s.state)).toEqual([
      'BOOKED',
      'BOOKED',
      'BOOKED',
      'AVAILABLE',
    ]);
  });

  it('blocks free hours for maintenance and leaves booked hours alone', async () => {
    const result = await pos.block(
      ownerId,
      courtId,
      { date: tomorrow, hours: [10, 11, 12, 13], days: 1, reason: 'Turf maintenance' },
      false,
    );
    expect(result).toEqual({ changed: 1, skippedBooked: 3 });
    const calendar = await pos.calendar(venueId, tomorrow);
    expect(calendar[0]!.slots[3]).toMatchObject({
      state: 'BLOCKED',
      blockReason: 'Turf maintenance',
    });
    await pos.block(ownerId, courtId, { date: tomorrow, hours: [13], days: 1 }, true);
    expect((await pos.calendar(venueId, tomorrow))[0]!.slots[3]!.state).toBe('AVAILABLE');
  });

  it('blocks separate stretches of the day in one go', async () => {
    const result = await pos.block(
      ownerId,
      courtId,
      { date: tomorrow, hours: [10, 13], days: 2, reason: 'Coaching' },
      false,
    );
    expect(result).toEqual({ changed: 1, skippedBooked: 1 });
    const states = (await pos.calendar(venueId, tomorrow))[0]!.slots.map((s) => s.state);
    expect(states).toEqual(['BOOKED', 'BOOKED', 'BOOKED', 'BLOCKED']);
    await pos.block(ownerId, courtId, { date: tomorrow, hours: [10, 13], days: 2 }, true);
    expect((await pos.calendar(venueId, tomorrow))[0]!.slots[3]!.state).toBe('AVAILABLE');
  });

  it('cancels counter bookings but never app bookings from the POS', async () => {
    const rows = (await pos.list(venueId, { date: tomorrow, page: 1 })).rows;
    const phone = rows.find((r) => r.channel === 'PHONE')!;
    const cancelled = await pos.cancel(ownerId, phone.id, 'Customer called to cancel');
    expect(cancelled.status).toBe('CANCELLED');
    expect((await pos.calendar(venueId, tomorrow))[0]!.slots[2]!.state).toBe('AVAILABLE');
  });

  it('reprices unbooked hours from price rules and keeps sold hours at their price', async () => {
    const weekday = new Date(`${tomorrow}T00:00:00Z`).getUTCDay();
    const prices = async () =>
      (await pos.calendar(venueId, tomorrow))[0]!.slots.map((s) => s.price);
    const saver = await pos.createPriceRule(ownerId, venueId, {
      label: 'Afternoon saver',
      courtId: null,
      days: [weekday],
      date: null,
      fromHour: 10,
      toHour: 14,
      price: 99000,
    });
    // 10:00 and 11:00 are sold; 12:00 (cancelled) and 13:00 are open.
    expect(await prices()).toEqual([150000, 150000, 99000, 99000]);
    const holiday = await pos.createPriceRule(ownerId, venueId, {
      label: 'Festival',
      courtId,
      days: [],
      date: tomorrow,
      fromHour: 13,
      toHour: 14,
      price: 250000,
    });
    expect(await prices()).toEqual([150000, 150000, 99000, 250000]);
    await expect(
      pos.createPriceRule(cashierId, venueId, { ...holiday.rule, label: 'x' }),
    ).rejects.toThrow();
    await pos.deletePriceRule(ownerId, venueId, holiday.rule.id);
    await pos.deletePriceRule(ownerId, venueId, saver.rule.id);
    expect(await prices()).toEqual([150000, 150000, 150000, 150000]);
  });
});
