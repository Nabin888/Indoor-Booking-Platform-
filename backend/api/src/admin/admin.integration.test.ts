import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { ALL_PERMISSIONS } from '@kheldim/domain';
import { Database } from '../core';
import { BookingService } from '../bookings';
import { CatalogService } from '../catalog';
import { AdminAuthService } from './auth';
import { CampaignDispatcher } from './campaigns';
import { totp, totpStep } from './crypto';
import type { AdminIdentity } from './guard';
import { issueSetupToken, StaffService } from './staff';

// Opt-in like the other integration suites. Point DATABASE_URL at an isolated, migrated
// test database. Only rows created here (tagged with `tag`) are removed afterwards.
describe.skipIf(process.env.RUN_INTEGRATION !== 'true')('PostgreSQL admin integration', () => {
  const db = new Database();
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', { lazyConnect: true });
  const tag = randomUUID().slice(0, 8);
  const created = {
    admins: [] as string[],
    users: [] as string[],
    venues: [] as string[],
    offers: [] as string[],
    campaigns: [] as string[],
  };
  let sportId = '';
  const identity = (id: string): AdminIdentity => ({
    id,
    email: `${id}@test`,
    name: 'Test',
    role: 'SUPER_ADMIN',
    permissions: ALL_PERMISSIONS,
    sessionId: randomUUID(),
    stepUpAt: new Date(),
    requestId: 'integration',
  });
  async function superAdmin(status: 'ACTIVE' | 'INVITED' = 'ACTIVE') {
    const admin = await db.adminUser.create({
      data: {
        email: `super-${randomUUID()}@integration.test`,
        name: 'Integration super',
        role: 'SUPER_ADMIN',
        status,
        permissions: [],
        recoveryCodes: [],
        ...(status === 'ACTIVE' ? { passwordHash: 'scrypt$x', mfaSecret: 'sealed' } : {}),
      },
    });
    created.admins.push(admin.id);
    return admin;
  }
  async function venue(status: 'APPROVED' | 'SUBMITTED') {
    const owner = await db.user.create({
      data: { phone: `test-${randomUUID()}`, name: 'Integration owner', role: 'VENUE_OWNER' },
    });
    created.users.push(owner.id);
    const id = `itest-${tag}-${randomUUID().slice(0, 6)}`;
    await db.venue.create({
      data: {
        id,
        name: 'Integration arena',
        ownerId: owner.id,
        location: 'Test',
        city: 'Test',
        latitude: 27.7,
        longitude: 85.3,
        image: '',
        amenities: [],
        status,
      },
    });
    created.venues.push(id);
    const court = await db.court.create({
      data: {
        id: `${id}-c1`,
        name: 'Court 1',
        venueId: id,
        sportId,
        format: '5A',
        basePrice: 200000,
      },
    });
    const slots = await Promise.all(
      [2, 3, 4].map((day) =>
        db.slot.create({
          data: {
            courtId: court.id,
            startsAt: new Date(Date.now() + day * 86400000),
            endsAt: new Date(Date.now() + day * 86400000 + 3600000),
            price: 200000,
          },
        }),
      ),
    );
    return { id, slots };
  }
  async function player() {
    const user = await db.user.create({
      data: { phone: `test-${randomUUID()}`, name: 'Integration player' },
    });
    created.users.push(user.id);
    return user;
  }

  beforeAll(async () => {
    if (process.env.NODE_ENV === 'production')
      throw new Error('Integration tests cannot run in production');
    vi.stubEnv('ADMIN_ENCRYPTION_KEY', 'integration-only-admin-key-0123456789abcdef');
    vi.stubEnv('COMMISSION_BPS', '800');
    vi.stubEnv('ADVANCE_BPS', '1000');
    vi.stubEnv('QR_SECRET', 'integration-only-qr-secret-not-for-deploy');
    await db.$connect();
    await redis.connect();
    sportId = `sport-${tag}`;
    await db.sport.create({
      data: { id: sportId, name: 'Integration sport', icon: 'football-outline' },
    });
  }, 30000);

  afterAll(async () => {
    try {
      const bookings = (
        await db.booking.findMany({
          where: { venueId: { in: created.venues } },
          select: { id: true },
        })
      ).map((b) => b.id);
      await db.notification.deleteMany({
        where: {
          OR: [{ userId: { in: created.users } }, { campaignId: { in: created.campaigns } }],
        },
      });
      await db.notificationCampaign.deleteMany({ where: { id: { in: created.campaigns } } });
      await db.booking.deleteMany({ where: { id: { in: bookings } } });
      await db.offer.deleteMany({ where: { id: { in: created.offers } } });
      await db.slot.deleteMany({ where: { court: { venueId: { in: created.venues } } } });
      await db.court.deleteMany({ where: { venueId: { in: created.venues } } });
      await db.venue.deleteMany({ where: { id: { in: created.venues } } });
      await db.session.deleteMany({ where: { userId: { in: created.users } } });
      await db.user.deleteMany({ where: { id: { in: created.users } } });
      await db.adminUser.deleteMany({ where: { id: { in: created.admins } } });
      await db.sport.deleteMany({ where: { id: sportId } });
      await db.$transaction([
        db.$executeRaw`SET LOCAL kheldim.audit_purge = 'on'`,
        db.auditEvent.deleteMany({
          where: {
            OR: [
              { actorId: { in: [...created.admins, 'integration-test'] } },
              {
                entityId: {
                  in: [...created.admins, ...bookings, ...created.offers, ...created.campaigns],
                },
              },
            ],
          },
        }),
      ]);
    } finally {
      vi.unstubAllEnvs();
      await redis.quit();
      await db.$disconnect();
    }
  }, 30000);

  it('keeps the audit log append-only', async () => {
    const event = await db.auditEvent.create({
      data: {
        actorType: 'system',
        actorId: 'integration-test',
        action: 'test.event',
        entityId: tag,
      },
    });
    await expect(
      db.auditEvent.update({ where: { id: event.id }, data: { action: 'tampered' } }),
    ).rejects.toThrow();
    await expect(db.auditEvent.delete({ where: { id: event.id } })).rejects.toThrow();
    expect((await db.auditEvent.findUniqueOrThrow({ where: { id: event.id } })).action).toBe(
      'test.event',
    );
  });

  it('never leaves zero Super Admins, even when two demote each other at once', async () => {
    // Other active Super Admins in this database would make the invariant trivially true.
    const others = await db.adminUser.count({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' } });
    if (others > 0) return;
    const [a, b] = [await superAdmin(), await superAdmin()];
    const staff = new StaffService(db);
    const results = await Promise.allSettled([
      staff.update(identity(a.id), b.id, {
        role: 'PLATFORM_MANAGER',
        permissions: [],
        reason: 'race',
      }),
      staff.update(identity(b.id), a.id, {
        role: 'PLATFORM_MANAGER',
        permissions: [],
        reason: 'race',
      }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      await db.adminUser.count({
        where: { role: 'SUPER_ADMIN', status: 'ACTIVE', id: { in: [a.id, b.id] } },
      }),
    ).toBe(1);
  });

  it('refuses bookings at unapproved venues and accepts them once approved', async () => {
    const { id, slots } = await venue('SUBMITTED');
    const customer = await player();
    const bookings = new BookingService(db, redis, new CatalogService(db));
    await expect(
      bookings.create(customer.id, { slotId: slots[0]!.id, equipment: [] }, randomUUID()),
    ).rejects.toThrow(/not accepting bookings/);
    await expect(
      new CatalogService(db).availability(id, `${id}-c1`, new Date().toISOString().slice(0, 10)),
    ).rejects.toThrow(/not found/);
    await db.venue.update({ where: { id }, data: { status: 'APPROVED' } });
    const booking = await bookings.create(
      customer.id,
      { slotId: slots[0]!.id, equipment: [] },
      randomUUID(),
    );
    expect(booking.status).toBe('PAYMENT_PENDING');
  });

  it('cannot redeem a single-use offer twice under concurrent bookings', async () => {
    const { slots } = await venue('APPROVED');
    const admin = await superAdmin('INVITED');
    const offer = await db.offer.create({
      data: {
        code: `IT${tag.toUpperCase()}`,
        name: 'Integration offer',
        type: 'FIXED',
        value: 20000,
        startsAt: new Date(Date.now() - 60000),
        endsAt: new Date(Date.now() + 86400000),
        totalLimit: 1,
        fundedBy: 'PLATFORM',
        status: 'ACTIVE',
        createdById: admin.id,
        venueIds: [],
        sportIds: [],
      },
    });
    created.offers.push(offer.id);
    const bookings = new BookingService(db, redis, new CatalogService(db));
    const [p1, p2] = [await player(), await player()];
    const results = await Promise.allSettled([
      bookings.create(
        p1.id,
        { slotId: slots[1]!.id, equipment: [], couponCode: offer.code },
        randomUUID(),
      ),
      bookings.create(
        p2.id,
        { slotId: slots[2]!.id, equipment: [], couponCode: offer.code },
        randomUUID(),
      ),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    expect(fulfilled).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: expect.objectContaining({ message: expect.stringMatching(/fully redeemed/) }),
    });
    const row = await db.booking.findFirstOrThrow({ where: { offerId: offer.id } });
    // Platform-funded: the customer pays less, commission absorbs it, the venue's share is unchanged.
    expect(row.total).toBe(180000);
    expect(row.commission).toBe(16000 - 20000);
    expect(row.total - row.commission).toBe(200000 - 16000);
    expect(await db.offerRedemption.count({ where: { offerId: offer.id } })).toBe(1);
  });

  it('claims a due campaign exactly once and fans out idempotently', async () => {
    const recipient = await player();
    const admin = await superAdmin('INVITED');
    // The audience is the customers of a venue this test owns, so the fan-out never reaches
    // users that other suites create in the same database at the same time.
    const { id: venueId, slots } = await venue('APPROVED');
    await db.booking.create({
      data: {
        userId: recipient.id,
        venueId,
        originalSlotId: slots[0]!.id,
        courtName: 'Court 1',
        startsAt: slots[0]!.startsAt,
        endsAt: slots[0]!.endsAt,
        status: 'CONFIRMED',
        total: 200000,
        courtTotal: 200000,
        equipmentTotal: 0,
        advance: 20000,
        remaining: 180000,
        commission: 16000,
        code: `IT-${randomUUID().slice(0, 8).toUpperCase()}`,
        idempotencyKey: randomUUID(),
        requestHash: 'integration',
        expiresAt: new Date(Date.now() + 600000),
      },
    });
    const campaign = await db.notificationCampaign.create({
      data: {
        name: `Integration ${tag}`,
        title: 'Integration',
        body: 'Integration body',
        audience: { type: 'VENUE_CUSTOMERS', venueId },
        status: 'SCHEDULED',
        scheduledAt: new Date(Date.now() - 1000),
        createdById: admin.id,
      },
    });
    created.campaigns.push(campaign.id);
    const [one, two] = [new CampaignDispatcher(db), new CampaignDispatcher(db)];
    const claims = (await Promise.all([one.claim(), two.claim(), one.claim()])).filter(
      (id) => id === campaign.id,
    );
    expect(claims).toHaveLength(1);
    await one.fanOut(campaign.id);
    await db.notificationCampaign.update({
      where: { id: campaign.id },
      data: { status: 'SENDING' },
    });
    await one.fanOut(campaign.id); // A crash-recovery rerun must not duplicate anything.
    const mine = await db.notification.findMany({
      where: { campaignId: campaign.id, userId: recipient.id },
      include: { pushOutbox: true },
    });
    expect(mine).toHaveLength(1);
    expect(mine[0]?.pushOutbox).toBeTruthy();
    expect(await db.notification.count({ where: { campaignId: campaign.id } })).toBe(1);
    expect(
      (await db.notificationCampaign.findUniqueOrThrow({ where: { id: campaign.id } })).status,
    ).toBe('SENT');
  });

  async function invited(label: string) {
    const admin = await db.adminUser.create({
      data: {
        email: `${label}-${tag}@integration.test`,
        name: 'Invited',
        role: 'SPECIALIST_ADMIN',
        permissions: ['venues.view'],
        recoveryCodes: [],
      },
    });
    created.admins.push(admin.id);
    const link = await db.$transaction((tx) => issueSetupToken(tx, admin.id, 'INVITE', null));
    return { admin, token: link.setupUrl.split('/setup/')[1]! };
  }
  const meta = { ip: '', userAgent: 'vitest' };
  const passwordText = 'integration pass phrase 2026';

  it('signs staff in with email and password when two-step sign-in is off (default)', async () => {
    vi.stubEnv('ADMIN_MFA_REQUIRED', '');
    const { admin, token } = await invited('password');
    const auth = new AdminAuthService(db, redis);
    expect((await auth.describeSetup(token)).mfa).toBe(false);
    await expect(auth.beginSetup(token)).rejects.toThrow(/turned off/);
    const done = await auth.completeSetup(token, { password: passwordText });
    expect(done.recoveryCodes).toEqual([]);
    await expect(auth.describeSetup(token)).rejects.toThrow(/invalid or has expired/);
    await expect(
      auth.login({ email: admin.email, password: 'wrong password entirely' }, meta),
    ).rejects.toThrow(/Incorrect email or password/);
    const signedIn = await auth.login({ email: admin.email, password: passwordText }, meta);
    expect(signedIn).toMatchObject({ mfaRequired: false, admin: { status: 'ACTIVE' } });
    expect('token' in signedIn && signedIn.token.length).toBeGreaterThan(20);
    // Sensitive actions are confirmed with the password instead of a code.
    const session = await db.adminSession.findFirstOrThrow({
      where: { adminId: admin.id, revokedAt: null },
    });
    const identity: AdminIdentity = {
      id: admin.id,
      email: admin.email,
      name: admin.name,
      role: 'SPECIALIST_ADMIN',
      permissions: ['venues.view'],
      sessionId: session.id,
      stepUpAt: null,
      requestId: 'integration',
    };
    await expect(auth.stepUp(identity, { password: 'not my password' })).rejects.toThrow(
      /not correct/,
    );
    await expect(auth.stepUp(identity, { password: passwordText })).resolves.toMatchObject({
      stepUpAt: expect.any(String),
    });
  }, 30000);

  it('runs the two-step sign-in when ADMIN_MFA_REQUIRED=true', async () => {
    vi.stubEnv('ADMIN_MFA_REQUIRED', 'true');
    try {
      const { admin, token } = await invited('mfa');
      const auth = new AdminAuthService(db, redis);
      const enrollment = await auth.beginSetup(token);
      const codes = await auth.completeSetup(token, {
        password: passwordText,
        enrollment: enrollment.enrollment,
        code: totp(enrollment.secret, totpStep()),
      });
      expect(codes.recoveryCodes).toHaveLength(10);
      const challenge = await auth.login({ email: admin.email, password: passwordText }, meta);
      expect(challenge.mfaRequired).toBe(true);
      const session = await auth.completeMfa(
        {
          challenge: challenge.mfaRequired ? challenge.challenge : '',
          recoveryCode: codes.recoveryCodes[0]!,
        },
        meta,
      );
      expect(session.admin).toMatchObject({ status: 'ACTIVE', recoveryCodesLeft: 9 });
      // A recovery code works once.
      const again = await auth.login({ email: admin.email, password: passwordText }, meta);
      await expect(
        auth.completeMfa(
          {
            challenge: again.mfaRequired ? again.challenge : '',
            recoveryCode: codes.recoveryCodes[0]!,
          },
          meta,
        ),
      ).rejects.toThrow(/Incorrect/);
    } finally {
      vi.stubEnv('ADMIN_MFA_REQUIRED', '');
    }
  }, 30000);

  it('rejects a refund approved by the person who requested it at the database level', async () => {
    const customer = await player();
    const { slots } = await venue('APPROVED');
    const booking = await new BookingService(db, redis, new CatalogService(db)).create(
      customer.id,
      { slotId: slots[0]!.id, equipment: [] },
      randomUUID(),
    );
    const staffId = randomUUID();
    await expect(
      db.refundRequest.create({
        data: {
          bookingId: booking.id,
          amount: 100,
          reason: 'test',
          requestedById: staffId,
          reviewedById: staffId,
          status: 'APPROVED',
        },
      }),
    ).rejects.toThrow();
  });
});
