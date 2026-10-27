import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { Database } from './core';
import { enqueuePush, type PushEvent } from './push-events';
import { FirebasePushSender, PushService } from './push';

// Opt-in, like bookings.integration.test.ts. Point DATABASE_URL at an isolated,
// migrated test database. Only unique test users and their related rows are removed.
// Firebase is always replaced by a fake adapter; these tests never send remote pushes.
describe.skipIf(process.env.RUN_INTEGRATION !== 'true')('PostgreSQL push integration', () => {
  const db = new Database();
  let userId = '';
  let otherUserId = '';
  let sessionId = '';
  let otherSessionId = '';
  const sender = { send: vi.fn() };
  const service = new PushService(db, sender as unknown as FirebasePushSender);
  const identity = () => ({ id: userId, sessionId, role: 'PLAYER' });
  const otherIdentity = () => ({ id: otherUserId, sessionId: otherSessionId, role: 'PLAYER' });
  const installation = () => ({
    installationId: randomUUID(),
    installationSecret: randomBytes(32).toString('base64url'),
    platform: 'android' as const,
    token: `integration-fake-fcm-${randomUUID()}`,
  });
  const event = (reference = `push-integration:${randomUUID()}`): PushEvent => ({
    userId,
    reference,
    title: 'Keldim test update',
    body: 'This is an isolated integration test.',
    type: 'test',
    targetId: userId,
  });

  beforeAll(async () => {
    if (process.env.NODE_ENV === 'production')
      throw new Error('Push integration tests cannot run in production');
    await db.$connect();
    for (const other of [false, true]) {
      const user = await db.user.create({
        data: { phone: `push-test-${randomUUID()}`, name: 'Push integration user' },
      });
      const session = await db.session.create({
        data: {
          userId: user.id,
          refreshHash: randomUUID(),
          expiresAt: new Date(Date.now() + 3600000),
        },
      });
      if (other) {
        otherUserId = user.id;
        otherSessionId = session.id;
      } else {
        userId = user.id;
        sessionId = session.id;
      }
    }
    vi.stubEnv('FCM_ENABLED', 'true');
  }, 30000);

  afterEach(async () => {
    sender.send.mockReset();
    if (userId && otherUserId) {
      await db.notification.deleteMany({ where: { userId: { in: [userId, otherUserId] } } });
      await db.pushDevice.deleteMany({ where: { userId: { in: [userId, otherUserId] } } });
    }
  });
  afterAll(async () => {
    try {
      const ids = [userId, otherUserId].filter(Boolean);
      if (ids.length) {
        await db.notification.deleteMany({ where: { userId: { in: ids } } });
        await db.pushDevice.deleteMany({ where: { userId: { in: ids } } });
        await db.session.deleteMany({ where: { userId: { in: ids } } });
        await db.user.deleteMany({ where: { id: { in: ids } } });
      }
    } finally {
      vi.unstubAllEnvs();
      await db.$disconnect();
    }
  });

  it('supports multiple devices and blocks token or installation ownership theft', async () => {
    const phone = installation();
    const tablet = { ...installation(), platform: 'ios' as const };
    await service.register(identity(), phone);
    await service.register(identity(), tablet);
    expect(await db.pushDevice.count({ where: { userId, active: true } })).toBe(2);
    await expect(
      service.register(otherIdentity(), {
        ...phone,
        installationSecret: randomBytes(32).toString('base64url'),
      }),
    ).rejects.toThrow('could not be verified');
    await expect(
      service.register(otherIdentity(), { ...installation(), token: phone.token }),
    ).rejects.toThrow('another installation');
    expect((await db.pushDevice.findUniqueOrThrow({ where: { token: phone.token } })).userId).toBe(
      userId,
    );
  });

  it('allows a genuine device to switch accounts while a stale logout cannot disable it', async () => {
    const phone = installation();
    await service.register(identity(), phone);
    await service.register(otherIdentity(), phone);
    await service.revoke(identity(), phone);
    const row = await db.pushDevice.findUniqueOrThrow({
      where: { installationId: phone.installationId },
    });
    expect(row.userId).toBe(otherUserId);
    expect(row.sessionId).toBe(otherSessionId);
    expect(row.active).toBe(true);
    await service.revoke(otherIdentity(), phone);
    expect((await db.pushDevice.findUniqueOrThrow({ where: { id: row.id } })).active).toBe(false);
  });

  it('rolls notification history and its outbox back together', async () => {
    const input = event();
    await expect(
      db.$transaction(async (tx) => {
        await enqueuePush(tx, input);
        throw new Error('test-rollback');
      }),
    ).rejects.toThrow('test-rollback');
    expect(await db.notification.count({ where: { reference: input.reference } })).toBe(0);
    expect(
      await db.pushOutbox.count({ where: { notification: { reference: input.reference } } }),
    ).toBe(0);
  });

  it('keeps a stable event idempotent under concurrent enqueue attempts', async () => {
    const input = event();
    const results = await Promise.all([service.enqueue(input), service.enqueue(input)]);
    expect(results[0]?.id).toBe(results[1]?.id);
    expect(await db.notification.count({ where: { reference: input.reference } })).toBe(1);
    expect(await db.pushOutbox.count({ where: { notificationId: results[0]!.id } })).toBe(1);
  });

  it('never dispatches uncommitted work and dispatches it after commit', async () => {
    await service.register(identity(), installation());
    sender.send.mockImplementation(async (_event, tokens: string[]) =>
      tokens.map(() => ({ success: true, messageId: 'fake-message' })),
    );
    await db.$transaction(async (tx) => {
      await enqueuePush(tx, event());
      await service.drain();
      expect(sender.send).not.toHaveBeenCalled();
    });
    await service.drain();
    expect(sender.send).toHaveBeenCalledTimes(1);
  });

  it('leases a committed event to only one of two concurrent workers', async () => {
    await service.register(identity(), installation());
    const notification = await service.enqueue(event());
    sender.send.mockImplementation(async (_event, tokens: string[]) => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return tokens.map(() => ({ success: true, messageId: 'fake-message' }));
    });
    const secondWorker = new PushService(db, sender as unknown as FirebasePushSender);
    await Promise.all([service.drain(), secondWorker.drain()]);
    expect(sender.send).toHaveBeenCalledTimes(1);
    expect(
      (await db.pushOutbox.findUniqueOrThrow({ where: { notificationId: notification.id } }))
        .status,
    ).toBe('DELIVERED');
    expect(
      await db.pushDelivery.count({
        where: { outbox: { notificationId: notification.id }, status: 'DELIVERED' },
      }),
    ).toBe(1);
  });

  it('retries failed devices without resending to devices that already succeeded', async () => {
    await service.register(identity(), installation());
    await service.register(identity(), installation());
    const notification = await service.enqueue(event());
    sender.send.mockImplementationOnce(async () => [
      { success: true, messageId: 'fake-success' },
      { success: false, error: { code: 'messaging/server-unavailable' } },
    ]);
    await service.drain();
    const outbox = await db.pushOutbox.findUniqueOrThrow({
      where: { notificationId: notification.id },
    });
    expect(outbox.status).toBe('PENDING');
    expect(
      await db.pushDelivery.count({ where: { outboxId: outbox.id, status: 'DELIVERED' } }),
    ).toBe(1);
    await db.pushOutbox.update({ where: { id: outbox.id }, data: { nextAttemptAt: new Date(0) } });
    sender.send.mockImplementationOnce(async () => [{ success: true, messageId: 'fake-retry' }]);
    await service.drain();
    expect(sender.send.mock.calls[0]?.[1]).toHaveLength(2);
    expect(sender.send.mock.calls[1]?.[1]).toHaveLength(1);
    expect(
      await db.pushDelivery.count({ where: { outboxId: outbox.id, status: 'DELIVERED' } }),
    ).toBe(2);
  });

  it('does not deactivate a refreshed token when the old in-flight token is rejected', async () => {
    const phone = installation();
    await service.register(identity(), phone);
    await service.enqueue(event());
    const refreshed = `integration-refreshed-fcm-${randomUUID()}`;
    sender.send.mockImplementationOnce(async () => {
      await service.register(identity(), { ...phone, token: refreshed });
      return [{ success: false, error: { code: 'messaging/registration-token-not-registered' } }];
    });
    await service.drain();
    const row = await db.pushDevice.findUniqueOrThrow({
      where: { installationId: phone.installationId },
    });
    expect(row.token).toBe(refreshed);
    expect(row.active).toBe(true);
  });
});
