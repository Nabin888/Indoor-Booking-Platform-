import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type Redis from 'ioredis';
import { BookingService } from './bookings';
import type { CatalogService } from './catalog';
import type { Database } from './core';
import { enqueueBookingReminder } from './notifications';
import { OwnerController } from './owner';
import { PaymentService, type EsewaProvider } from './payments';
import { enqueuePush } from './push-events';
import { TeamsController } from './teams';

vi.mock('./push-events', () => ({ enqueuePush: vi.fn().mockResolvedValue({ id: 'event' }) }));

const bookingId = '61742712-4430-4ace-a763-224e1e952bb2';
const playerId = 'b582024e-e3f1-4ea0-9d7c-84ac6dfd5601';
function booking() {
  return {
    id: bookingId,
    userId: playerId,
    venueId: 'venue',
    venue: { name: 'Private venue name', image: '', cancellationHours: 24 },
    courtName: 'Court 2',
    code: 'PRIVATE-ENTRY-CODE',
    status: 'PAYMENT_PENDING',
    slotId: 'slot',
    total: 270000,
    advance: 21600,
    remaining: 248400,
    equipmentTotal: 0,
    commission: 21600,
    createdAt: new Date(),
    startsAt: new Date(Date.now() + 48 * 3600000),
    endsAt: new Date(Date.now() + 50 * 3600000),
    expiresAt: new Date(Date.now() + 600000),
    payment: { status: 'PENDING', provider: 'esewa', amount: 21600, transactionUuid: 'payment' },
  };
}
function database(row = booking()) {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    booking: {
      findUnique: vi.fn().mockResolvedValue(row),
      findUniqueOrThrow: vi.fn().mockResolvedValue(row),
      update: vi.fn().mockImplementation(async ({ data }) => Object.assign(row, data)),
    },
    bookingHour: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    payment: {
      update: vi.fn().mockImplementation(async ({ data }) => Object.assign(row.payment, data)),
    },
    commissionEntry: { create: vi.fn().mockResolvedValue({}) },
    auditEvent: { create: vi.fn().mockResolvedValue({}) },
    notification: { create: vi.fn().mockResolvedValue({ id: 'demo-event' }) },
    pushOutbox: { upsert: vi.fn() },
  };
  let transactionOpen = false;
  const db = {
    payment: { findUnique: vi.fn().mockResolvedValue(row.payment) },
    $transaction: vi.fn().mockImplementation(async (callback) => {
      transactionOpen = true;
      try {
        return await callback(tx);
      } finally {
        transactionOpen = false;
      }
    }),
  } as unknown as Database;
  return { db, tx, row, transactionOpen: () => transactionOpen };
}

describe('push workflow trust boundaries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('PAYMENT_MODE', 'esewa');
    vi.stubEnv('QR_SECRET', 'unit-test-booking-pass-secret-at-least-32-characters');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('does not enqueue success when server-side payment verification rejects', async () => {
    const { db } = database();
    const bookings = { get: vi.fn().mockResolvedValue(booking()) } as unknown as BookingService;
    const provider = {
      verify: vi.fn().mockRejectedValue(new Error('Payment is not complete')),
    } as unknown as EsewaProvider;
    await expect(
      new PaymentService(db, bookings, provider).verify(bookingId, playerId),
    ).rejects.toThrow('not complete');
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(enqueuePush).not.toHaveBeenCalled();
  });

  it('queues one privacy-safe confirmation inside the successful verification transaction', async () => {
    const state = database();
    const bookings = { get: vi.fn().mockResolvedValue(state.row) } as unknown as BookingService;
    const provider = {
      verify: vi.fn().mockResolvedValue('VERIFIED-PROVIDER-REFERENCE'),
    } as unknown as EsewaProvider;
    vi.mocked(enqueuePush).mockImplementationOnce(async () => {
      expect(state.transactionOpen()).toBe(true);
      return { id: 'event' } as never;
    });
    const service = new PaymentService(state.db, bookings, provider);
    expect((await service.verify(bookingId, playerId)).status).toBe('CONFIRMED');
    await service.verify(bookingId, playerId);
    expect(provider.verify).toHaveBeenCalledTimes(1);
    expect(enqueuePush).toHaveBeenCalledTimes(1);
    const event = vi.mocked(enqueuePush).mock.calls[0]![1];
    expect(event).toMatchObject({
      type: 'booking_confirmed',
      targetId: bookingId,
      userId: playerId,
    });
    expect(event.body).not.toContain(state.row.code);
    expect(event.body).not.toContain(state.row.venue.name);
    expect(event.body).not.toContain('VERIFIED-PROVIDER-REFERENCE');
  });

  it('announces payment review, never booking confirmation, for a late verified advance', async () => {
    const state = database();
    state.row.expiresAt = new Date(0);
    const result = await new PaymentService(
      state.db,
      {} as BookingService,
      {} as EsewaProvider,
    ).confirm(bookingId, 'verified-reference');
    expect(result.status).toBe('REFUND_PENDING');
    expect(state.tx.commissionEntry.create).not.toHaveBeenCalled();
    expect(enqueuePush).toHaveBeenCalledWith(
      state.tx,
      expect.objectContaining({ type: 'payment_verified' }),
    );
  });

  it('preserves a labelled in-app simulation history without a remote-payment push', async () => {
    vi.stubEnv('PAYMENT_MODE', 'development');
    const { db, tx } = database();
    const service = new PaymentService(db, {} as BookingService, {} as EsewaProvider);
    await service.confirm(bookingId, `DEV-${bookingId}`);
    await service.confirm(bookingId, `DEV-${bookingId}`);
    expect(tx.notification.create).toHaveBeenCalledTimes(1);
    expect(tx.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: playerId,
        reference: `confirmed:${bookingId}`,
        type: 'booking_confirmed',
        targetId: bookingId,
        title: 'Demo booking confirmed',
        body: expect.stringContaining('No real payment was made'),
      }),
    });
    expect(enqueuePush).not.toHaveBeenCalled();
    expect(tx.pushOutbox.upsert).not.toHaveBeenCalled();
  });

  it('announces a venue-recorded cash booking without claiming an eSewa advance', async () => {
    const state = database();
    state.row.payment = null as never;
    Object.assign(state.tx.payment, {
      create: vi.fn().mockImplementation(async ({ data }) => {
        state.row.payment = data;
        return data;
      }),
    });
    Object.assign(state.db, {
      slot: { findUnique: vi.fn().mockResolvedValue({ court: { venue: { ownerId: 'owner' } } }) },
      user: {
        upsert: vi
          .fn()
          .mockResolvedValue({ id: playerId, name: 'Player', phone: '+9779801234567' }),
      },
    });
    const bookings = {
      create: vi.fn().mockResolvedValue({ id: bookingId }),
    } as unknown as BookingService;
    const result = await new OwnerController(state.db, bookings, {} as CatalogService).walkIn(
      { user: { id: 'owner', role: 'VENUE_OWNER', sessionId: 'session' } },
      { slotId: bookingId, name: 'Player', phone: '+9779801234567', equipment: [] },
      playerId,
    );
    expect(result.data.status).toBe('CONFIRMED');
    expect(result.data.source).toBe('WALK_IN');
    const event = vi.mocked(enqueuePush).mock.calls[0]![1];
    expect(event.type).toBe('booking_confirmed');
    expect(event.body).not.toMatch(/eSewa|advance|payment/i);
  });

  it('queues cancellation once and rejects another user before enqueueing', async () => {
    const { db, row } = database();
    const service = new BookingService(db, {} as Redis, {} as CatalogService);
    await expect(service.cancel(bookingId, 'other-user')).rejects.toThrow('not found');
    expect(enqueuePush).not.toHaveBeenCalled();
    await service.cancel(bookingId, playerId);
    await service.cancel(bookingId, playerId);
    expect(row.status).toBe('CANCELLED');
    expect(enqueuePush).toHaveBeenCalledTimes(1);
    expect(enqueuePush).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: 'booking_cancelled', targetId: bookingId }),
    );
  });

  it.each(['CANCELLED', 'REFUND_PENDING', 'EXPIRED'])(
    'skips reminders for %s bookings',
    async (status) => {
      const { db, row } = database();
      row.status = status;
      await enqueueBookingReminder(db, bookingId);
      expect(enqueuePush).not.toHaveBeenCalled();
    },
  );

  it('skips an elapsed reminder and queues an upcoming confirmed booking', async () => {
    const { db, row } = database();
    row.status = 'CONFIRMED';
    row.startsAt = new Date(0);
    await enqueueBookingReminder(db, bookingId);
    expect(enqueuePush).not.toHaveBeenCalled();
    row.startsAt = new Date(Date.now() + 1800000);
    await enqueueBookingReminder(db, bookingId);
    expect(enqueuePush).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: 'booking_reminder', reference: `reminder:${bookingId}` }),
    );
  });

  it('queues generic team-message alerts for other members without exposing chat contents', async () => {
    const tx = {
      teamMessage: {
        create: vi.fn().mockResolvedValue({ id: 'message', text: 'Private message content' }),
      },
      teamMember: { findMany: vi.fn().mockResolvedValue([{ userId: 'other-player' }]) },
    };
    const db = {
      teamMember: { findUnique: vi.fn().mockResolvedValue({ captain: true }) },
      $transaction: vi.fn().mockImplementation((callback) => callback(tx)),
    } as unknown as Database;
    await new TeamsController(db).send(
      { user: { id: playerId, role: 'PLAYER', sessionId: 'session' } },
      bookingId,
      { text: 'Private message content' },
    );
    expect(tx.teamMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { teamId: bookingId, userId: { not: playerId } } }),
    );
    const event = vi.mocked(enqueuePush).mock.calls[0]![1];
    expect(event).toMatchObject({
      type: 'chat_message',
      targetId: bookingId,
      userId: 'other-player',
    });
    expect(event.body).not.toContain('Private message content');
  });
});
