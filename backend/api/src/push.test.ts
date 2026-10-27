import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import type { Database } from './core';
import { enqueuePush } from './push-events';
import {
  FirebasePushSender,
  PushController,
  PushService,
  pushErrorCode,
  pushRetryDelay,
  registerDeviceSchema,
} from './push';

const user = { id: 'user-a', sessionId: 'session-a', role: 'PLAYER' };
const input = {
  installationId: '00000000-0000-4000-8000-000000000001',
  installationSecret: 'random-installation-secret-with-32-characters',
  platform: 'android' as const,
  token: 'opaque-fcm-registration-token-123456',
};
const digest = createHash('sha256').update(input.installationSecret).digest('hex');
const device = {
  id: 'device-a',
  userId: user.id,
  sessionId: user.sessionId,
  platform: 'android',
  active: true,
  token: input.token,
  installationId: input.installationId,
  installationHash: digest,
};

function registrationFixture(existing: object | null = null, tokenOwner: object | null = null) {
  const db = {
    session: { findFirst: vi.fn().mockResolvedValue({ id: user.sessionId }) },
    pushDevice: {
      findUnique: vi
        .fn()
        .mockImplementation(async (query) => (query.where.installationId ? existing : tokenOwner)),
      count: vi.fn().mockResolvedValue(0),
      upsert: vi.fn().mockResolvedValue(device),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (callback) => callback(db));
  return {
    db,
    service: new PushService(
      db as unknown as Database,
      { send: vi.fn() } as unknown as FirebasePushSender,
    ),
  };
}

function deliveryFixture(codes: (string | null)[] = [null]) {
  const devices = codes.map((_, i) => ({
    ...device,
    id: `device-${i}`,
    token: `${input.token}-${i}`,
  }));
  const deliveries = devices.map((d, i) => ({
    id: `delivery-${i}`,
    deviceId: d.id,
    status: 'PENDING',
    attempts: 0,
  }));
  const notification = {
    id: 'notification-a',
    userId: user.id,
    title: 'Keldim',
    body: 'An update is available.',
    type: 'test',
    targetId: user.id,
  };
  const outbox = {
    id: 'outbox-a',
    notification,
    leaseToken: 'lease-a',
    attempts: 1,
    expiresAt: new Date(Date.now() + 3600000),
  };
  const db = {
    pushOutbox: {
      findFirst: vi.fn().mockResolvedValue(outbox),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    pushDevice: {
      findMany: vi.fn().mockResolvedValue(devices),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    pushDelivery: {
      createMany: vi.fn().mockResolvedValue({ count: codes.length }),
      findMany: vi
        .fn()
        .mockImplementation(async () => deliveries.filter((d) => d.status === 'PENDING')),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      update: vi.fn().mockImplementation(async ({ where, data }) =>
        Object.assign(
          deliveries.find((d) => d.id === where.id)!,
          data,
        ),
      ),
      count: vi
        .fn()
        .mockImplementation(async () => deliveries.filter((d) => d.status === 'DELIVERED').length),
    },
    booking: { findUnique: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (callback) => callback(db));
  const sender = {
    send: vi
      .fn()
      .mockResolvedValue(
        codes.map((code) =>
          code
            ? { success: false, error: { code, message: 'must-not-persist-private-token' } }
            : { success: true, messageId: 'provider-opaque-id' },
        ),
      ),
  };
  return {
    db,
    sender,
    deliveries,
    outbox,
    service: new PushService(db as unknown as Database, sender as unknown as FirebasePushSender),
  };
}

describe('push device ownership', () => {
  it('binds the authenticated user/session and hashes the installation secret without returning tokens', async () => {
    const { db, service } = registrationFixture();
    await expect(service.register(user, input)).resolves.toEqual({
      id: device.id,
      platform: 'android',
      active: true,
    });
    expect(db.pushDevice.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          userId: user.id,
          sessionId: user.sessionId,
          installationHash: digest,
        }),
      }),
    );
    expect(registerDeviceSchema.safeParse({ ...input, userId: 'another-user' }).success).toBe(
      false,
    );
  });
  it('blocks claiming a known installation without its original proof', async () => {
    const { db, service } = registrationFixture({ ...device, installationHash: 'a'.repeat(64) });
    await expect(service.register(user, input)).rejects.toThrow('could not be verified');
    expect(db.pushDevice.upsert).not.toHaveBeenCalled();
  });
  it('blocks claiming another installation by knowing only its FCM token', async () => {
    const { db, service } = registrationFixture(null, {
      ...device,
      installationId: 'another-installation',
    });
    await expect(service.register(user, input)).rejects.toThrow('another installation');
    expect(db.pushDevice.upsert).not.toHaveBeenCalled();
  });
  it('permits a genuine installation to rebind on login or auth refresh', async () => {
    const { db, service } = registrationFixture(
      { ...device, userId: 'old-account', sessionId: 'old-session' },
      device,
    );
    await service.register(user, input);
    expect(db.pushDevice.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          userId: user.id,
          sessionId: user.sessionId,
          active: true,
        }),
      }),
    );
  });
  it('scopes logout to the current session so an old logout cannot revoke a new account binding', async () => {
    const { db, service } = registrationFixture();
    await service.revoke(user, input);
    expect(db.pushDevice.updateMany).toHaveBeenCalledWith({
      where: {
        installationId: input.installationId,
        installationHash: digest,
        userId: user.id,
        sessionId: user.sessionId,
      },
      data: { active: false },
    });
  });
  it('rejects expired sessions even when called outside the HTTP guard', async () => {
    const { db, service } = registrationFixture();
    db.session.findFirst.mockResolvedValue(null);
    await expect(service.register(user, input)).rejects.toThrow('session expired');
    expect(db.pushDevice.upsert).not.toHaveBeenCalled();
  });
});

describe('durable FCM dispatch', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('never claims or sends pending work when FCM is disabled', async () => {
    vi.stubEnv('FCM_ENABLED', 'false');
    const { db, sender, service } = deliveryFixture();
    await service.drain();
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(sender.send).not.toHaveBeenCalled();
  });
  it('does not resend successfully delivered devices during partial-failure retries', async () => {
    const { db, sender, deliveries, service } = deliveryFixture([
      null,
      'messaging/server-unavailable',
    ]);
    await service.dispatchClaimed('outbox-a', 'lease-a');
    expect(deliveries.map((d) => d.status)).toEqual(['DELIVERED', 'PENDING']);
    sender.send.mockResolvedValue([{ success: true, messageId: 'second' }]);
    await service.dispatchClaimed('outbox-a', 'lease-a');
    expect(sender.send.mock.calls[1]?.[1]).toEqual([`${input.token}-1`]);
    expect(db.pushOutbox.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'DELIVERED' }) }),
    );
  });
  it('deactivates invalid tokens with the exact sent token/session, without retaining provider messages', async () => {
    const { db, deliveries, service } = deliveryFixture([
      'messaging/registration-token-not-registered',
    ]);
    await service.dispatchClaimed('outbox-a', 'lease-a');
    expect(deliveries[0]?.status).toBe('INVALID');
    expect(db.pushDevice.updateMany).toHaveBeenCalledWith({
      where: { id: 'device-0', token: `${input.token}-0`, sessionId: user.sessionId },
      data: { active: false },
    });
    expect(db.pushDelivery.update.mock.calls[0]?.[0].data.lastError).toBe('INVALID_TOKEN');
    expect(JSON.stringify(db.pushDelivery.update.mock.calls)).not.toContain(
      'must-not-persist-private-token',
    );
  });
  it('keeps work pending when Firebase credentials are missing', async () => {
    const { db, sender, deliveries, service } = deliveryFixture();
    sender.send.mockRejectedValue({ code: 'app/invalid-credential', message: 'private-path' });
    await service.dispatchClaimed('outbox-a', 'lease-a');
    expect(deliveries[0]?.status).toBe('PENDING');
    expect(db.pushOutbox.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PENDING', lastError: 'PROVIDER_CONFIGURATION' }),
      }),
    );
  });
  it('does not deliver an old reminder after the booking is cancelled', async () => {
    const { db, sender, outbox, service } = deliveryFixture();
    outbox.notification.type = 'booking_reminder';
    outbox.notification.targetId = 'booking-a';
    db.booking.findUnique.mockResolvedValue({
      userId: user.id,
      status: 'CANCELLED',
      startsAt: new Date(Date.now() + 3600000),
    });
    await service.dispatchClaimed('outbox-a', 'lease-a');
    expect(sender.send).not.toHaveBeenCalled();
    expect(db.pushOutbox.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'EXPIRED' }) }),
    );
  });
  it('never sends a queued old-account notification to a re-bound installation', async () => {
    const { db, sender, service } = deliveryFixture();
    db.pushDevice.findMany.mockResolvedValue([]);
    await service.dispatchClaimed('outbox-a', 'lease-a');
    expect(sender.send).not.toHaveBeenCalled();
    expect(db.pushDelivery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'SKIPPED' } }),
    );
  });
  it('uses safe error categories and a bounded, at least one-minute exponential backoff', () => {
    expect(pushErrorCode({ code: 'messaging/mismatched-credential' })).toBe(
      'PROVIDER_CONFIGURATION',
    );
    expect(pushErrorCode(new Error('private-token'))).toBe('PROVIDER_UNAVAILABLE');
    expect(pushRetryDelay(1)).toBe(60000);
    expect(pushRetryDelay(2)).toBe(120000);
    expect(pushRetryDelay(100)).toBe(3600000);
  });
});

describe('transactional event helper and test endpoint', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('uses stable unique references and one outbox per history item', async () => {
    const tx = {
      notification: {
        upsert: vi.fn().mockResolvedValue({ id: 'notification-a', userId: user.id }),
      },
      pushOutbox: { upsert: vi.fn() },
    };
    const event = {
      userId: user.id,
      reference: 'confirmed:booking-a',
      title: 'Booking confirmed',
      body: 'Open Keldim for details.',
      type: 'booking_confirmed' as const,
      targetId: 'booking-a',
    };
    await enqueuePush(tx as never, event);
    await enqueuePush(tx as never, event);
    expect(
      tx.notification.upsert.mock.calls.every(
        ([query]) => query.where.reference === event.reference,
      ),
    ).toBe(true);
    expect(
      tx.pushOutbox.upsert.mock.calls.every(
        ([query]) =>
          query.where.notificationId === 'notification-a' && Object.keys(query.update).length === 0,
      ),
    ).toBe(true);
  });
  it('rejects a reference colliding with another user', async () => {
    const tx = {
      notification: {
        upsert: vi.fn().mockResolvedValue({ id: 'notification-a', userId: 'other-user' }),
      },
      pushOutbox: { upsert: vi.fn() },
    };
    await expect(
      enqueuePush(tx as never, {
        userId: user.id,
        reference: 'event',
        title: 'Update',
        body: 'Open Keldim.',
        type: 'test',
        targetId: user.id,
      }),
    ).rejects.toThrow('recipient mismatch');
    expect(tx.pushOutbox.upsert).not.toHaveBeenCalled();
  });
  it('keeps the self-test endpoint unavailable in production or without explicit opt-in', async () => {
    const push = { enqueue: vi.fn() };
    const controller = new PushController(push as never);
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FCM_ENABLED', 'true');
    vi.stubEnv('FCM_TEST_SEND_ENABLED', 'true');
    await expect(controller.test({ user }, {})).rejects.toThrow();
    expect(push.enqueue).not.toHaveBeenCalled();
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('FCM_TEST_SEND_ENABLED', 'false');
    await expect(controller.test({ user }, {})).rejects.toThrow();
  });
});
