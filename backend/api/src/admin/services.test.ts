import { describe, expect, it, vi } from 'vitest';
import type { Offer } from '@prisma/client';
import type Redis from 'ioredis';
import { ALL_PERMISSIONS, PERMISSION_PRESETS, type Permission } from '@kheldim/domain';
import type { Database } from '../core';
import { BookingService } from '../bookings';
import { CatalogService } from '../catalog';
import type { AdminIdentity } from './guard';
import { StaffService } from './staff';
import { RefundService, csv } from './operations';
import { applyOffer, offerDiscount, offerProblem, offerState, type OfferContext } from './offers';
import { audienceWhere, CampaignDispatcher, CampaignService } from './campaigns';
import type { PlatformSettings } from './settings';
import {
  applicationSchema,
  sniffDocument,
  staffApplicationSchema,
  VenueReviewService,
  type SlotPlanner,
} from './venues';

const identity = (over: Partial<AdminIdentity> = {}): AdminIdentity => ({
  id: 'super-a',
  email: 'a@k.np',
  name: 'A',
  role: 'SUPER_ADMIN',
  permissions: ALL_PERMISSIONS,
  sessionId: 's',
  stepUpAt: new Date(),
  requestId: 'req-1',
  ...over,
});
const adminRow = (over: Record<string, unknown>) => ({
  id: 'x',
  email: 'x@k.np',
  name: 'X',
  role: 'SPECIALIST_ADMIN',
  status: 'ACTIVE',
  permissions: [],
  mfaSecret: 'sealed',
  ...over,
});
/** A transaction double whose staff rows come from `rows`. */
function staffDb(rows: Record<string, ReturnType<typeof adminRow>>, supers: number) {
  const tx = {
    $queryRaw: vi.fn(),
    adminUser: {
      findUnique: vi.fn(({ where }: { where: { id?: string; email?: string } }) =>
        Promise.resolve(where.id ? (rows[where.id] ?? null) : null),
      ),
      count: vi.fn().mockResolvedValue(supers),
      update: vi.fn(({ data }: { data: object }) =>
        Promise.resolve({ ...adminRow({}), ...data, createdAt: new Date() }),
      ),
    },
    adminSession: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    auditEvent: { create: vi.fn() },
  };
  const db = {
    $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  } as unknown as Database;
  return { db, tx };
}

describe('staff invariants', () => {
  it('refuses to demote or suspend the last active Super Admin', async () => {
    const rows = {
      'super-a': adminRow({ id: 'super-a', role: 'SUPER_ADMIN' }),
      'super-b': adminRow({ id: 'super-b', role: 'SUPER_ADMIN' }),
    };
    // super-a is acting on super-b while the count shows only one active Super Admin.
    const { db, tx } = staffDb(rows, 1);
    const staff = new StaffService(db);
    await expect(
      staff.update(identity(), 'super-b', { role: 'PLATFORM_MANAGER', reason: 'restructure' }),
    ).rejects.toThrow(/last active Super Admin/);
    await expect(staff.setStatus(identity(), 'super-b', 'SUSPENDED', 'leaving')).rejects.toThrow(
      /last active Super Admin/,
    );
    expect(tx.adminUser.update).not.toHaveBeenCalled();
  });
  it('allows demotion when another Super Admin remains, and audits it', async () => {
    const rows = {
      'super-a': adminRow({ id: 'super-a', role: 'SUPER_ADMIN' }),
      'super-b': adminRow({ id: 'super-b', role: 'SUPER_ADMIN' }),
    };
    const { db, tx } = staffDb(rows, 2);
    await new StaffService(db).update(identity(), 'super-b', {
      role: 'PLATFORM_MANAGER',
      permissions: ['venues.view'],
      reason: 'new role',
    });
    expect(tx.adminSession.updateMany).toHaveBeenCalled();
    expect(tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'admin.role_changed',
        entityId: 'super-b',
        reason: 'new role',
        actorId: 'super-a',
      }),
    });
  });
  it('stops a Platform Manager from modifying a Super Admin', async () => {
    const managerPermissions = [
      ...PERMISSION_PRESETS.PLATFORM_MANAGER,
      'admin.users.manage',
    ] as Permission[];
    const rows = {
      manager: adminRow({
        id: 'manager',
        role: 'PLATFORM_MANAGER',
        permissions: managerPermissions,
      }),
      'super-a': adminRow({ id: 'super-a', role: 'SUPER_ADMIN' }),
    };
    const { db, tx } = staffDb(rows, 2);
    const actor = identity({
      id: 'manager',
      role: 'PLATFORM_MANAGER',
      permissions: managerPermissions,
    });
    const staff = new StaffService(db);
    await expect(
      staff.update(actor, 'super-a', { role: 'SPECIALIST_ADMIN', reason: 'takeover' }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(staff.setStatus(actor, 'super-a', 'SUSPENDED', 'takeover')).rejects.toMatchObject({
      status: 403,
    });
    await expect(staff.reset(actor, 'super-a', 'takeover')).rejects.toMatchObject({ status: 403 });
    expect(tx.adminUser.update).not.toHaveBeenCalled();
  });
  it('re-checks the actor under the lock: a just-demoted admin cannot act', async () => {
    const rows = {
      'super-a': adminRow({ id: 'super-a', role: 'PLATFORM_MANAGER', permissions: [] }),
      spec: adminRow({ id: 'spec' }),
    };
    const { db } = staffDb(rows, 1);
    await expect(
      new StaffService(db).setStatus(identity(), 'spec', 'SUSPENDED', 'test'),
    ).rejects.toMatchObject({ status: 403 });
  });
  it('refuses self-elevation', async () => {
    const rows = {
      'super-a': adminRow({
        id: 'super-a',
        role: 'PLATFORM_MANAGER',
        permissions: ['admin.users.manage'],
      }),
    };
    const { db } = staffDb(rows, 1);
    const actor = identity({ role: 'PLATFORM_MANAGER', permissions: ['admin.users.manage'] });
    await expect(
      new StaffService(db).update(actor, 'super-a', {
        permissions: ['finance.export'],
        reason: 'me',
      }),
    ).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe('refund controls', () => {
  function refundDb(refund: Record<string, unknown>, paid = 50000, refunded = 0) {
    const tx = {
      $queryRaw: vi.fn(),
      refundRequest: {
        findUnique: vi.fn().mockResolvedValue(refund),
        update: vi.fn(({ data }: { data: object }) => Promise.resolve({ ...refund, ...data })),
        aggregate: vi.fn().mockResolvedValue({ _sum: { amount: refunded } }),
      },
      payment: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ status: 'VERIFIED', provider: 'esewa', amount: paid }),
      },
      booking: { update: vi.fn() },
      notification: { upsert: vi.fn().mockResolvedValue({ id: 'n', userId: 'customer' }) },
      pushOutbox: { upsert: vi.fn() },
      auditEvent: { create: vi.fn() },
    };
    return {
      tx,
      db: { $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)) } as unknown as Database,
    };
  }
  const refund = {
    id: 'r1',
    status: 'REQUESTED',
    requestedById: 'super-a',
    amount: 40000,
    bookingId: 'b1',
    booking: { status: 'REFUND_PENDING', userId: 'customer' },
  };
  it('requires a second person to approve', async () => {
    const { db, tx } = refundDb(refund);
    await expect(new RefundService(db).approve(identity(), 'r1')).rejects.toThrow(
      /different staff member/,
    );
    expect(tx.refundRequest.update).not.toHaveBeenCalled();
  });
  it('audits approval and completion, and never exceeds what was paid online', async () => {
    const { db, tx } = refundDb(refund);
    await new RefundService(db).approve(identity({ id: 'finance-b' }), 'r1', 'checked');
    expect(tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'refund.approved', actorId: 'finance-b' }),
    });
    const approved = { ...refund, status: 'APPROVED' };
    const over = refundDb(approved, 50000, 20000);
    await expect(
      new RefundService(over.db).complete(identity({ id: 'finance-b' }), 'r1', 'ESEWA-RF-1'),
    ).rejects.toThrow(/more than was paid/);
    const fine = refundDb(approved);
    await new RefundService(fine.db).complete(identity({ id: 'finance-b' }), 'r1', 'ESEWA-RF-1');
    expect(fine.tx.booking.update).toHaveBeenCalledWith({
      where: { id: 'b1' },
      data: { status: 'REFUNDED' },
    });
    expect(fine.tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'refund.completed' }),
    });
  });
});

const offer = (over: Partial<Offer> = {}): Offer => ({
  id: 'o1',
  code: 'FUTSAL10',
  name: 'Ten off',
  description: null,
  type: 'PERCENTAGE',
  value: 1000,
  maxDiscount: null,
  minAmount: 0,
  startsAt: new Date(Date.now() - 86400000),
  endsAt: new Date(Date.now() + 86400000),
  totalLimit: null,
  perUserLimit: 1,
  firstBookingOnly: false,
  venueIds: [],
  sportIds: [],
  fundedBy: 'PLATFORM',
  status: 'ACTIVE',
  createdById: 'a',
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});
const ctx = (over: Partial<OfferContext> = {}): OfferContext => ({
  now: new Date(),
  venueId: 'v1',
  sportIds: ['futsal'],
  courtTotal: 200000,
  userRedemptions: 0,
  totalRedemptions: 0,
  priorBookings: 0,
  ...over,
});
describe('coupon validation', () => {
  it('accepts a valid offer and computes capped discounts on the court price only', () => {
    expect(offerProblem(offer(), ctx())).toBeUndefined();
    expect(offerDiscount(offer(), 200000)).toBe(20000);
    expect(offerDiscount(offer({ maxDiscount: 5000 }), 200000)).toBe(5000);
    expect(offerDiscount(offer({ type: 'FIXED', value: 999999 }), 120000)).toBe(120000);
  });
  it('rejects expired, future, draft and disabled offers', () => {
    expect(offerProblem(offer({ endsAt: new Date(Date.now() - 1) }), ctx())).toMatch(/expired/);
    expect(offerProblem(offer({ startsAt: new Date(Date.now() + 60000) }), ctx())).toMatch(
      /not started/,
    );
    expect(offerProblem(offer({ status: 'DRAFT' }), ctx())).toMatch(/not available/);
    expect(offerProblem(offer({ status: 'DISABLED' }), ctx())).toMatch(/not available/);
    expect(offerState(offer({ status: 'DISABLED' }))).toBe('DISABLED');
  });
  it('enforces venue, sport, minimum, first-booking and redemption limits', () => {
    expect(offerProblem(offer({ venueIds: ['v2'] }), ctx())).toMatch(/venue/);
    expect(offerProblem(offer({ sportIds: ['badminton'] }), ctx())).toMatch(/sport/);
    expect(offerProblem(offer({ minAmount: 300000 }), ctx())).toMatch(/minimum/);
    expect(offerProblem(offer({ firstBookingOnly: true }), ctx({ priorBookings: 1 }))).toMatch(
      /first booking/,
    );
    expect(offerProblem(offer({ perUserLimit: 1 }), ctx({ userRedemptions: 1 }))).toMatch(
      /already used/,
    );
    expect(offerProblem(offer({ totalLimit: 10 }), ctx({ totalRedemptions: 10 }))).toMatch(
      /fully redeemed/,
    );
  });
  it('locks the offer row, rejects unknown codes and keeps a meaningful advance', async () => {
    const tx = {
      $queryRaw: vi.fn(),
      offer: { findUnique: vi.fn().mockResolvedValue(null) },
      offerRedemption: { count: vi.fn().mockResolvedValue(0) },
      booking: { count: vi.fn().mockResolvedValue(0) },
    };
    const input = {
      code: 'NOPE',
      userId: 'u',
      venueId: 'v1',
      sportIds: ['futsal'],
      courtTotal: 200000,
      equipmentTotal: 0,
      commissionBps: 800,
      advanceBps: 1000,
    };
    await expect(applyOffer(tx as never, input)).rejects.toThrow(/not valid/);
    expect(tx.$queryRaw).toHaveBeenCalled();
    tx.offer.findUnique.mockResolvedValue(offer({ type: 'PERCENTAGE', value: 10000 }));
    await expect(applyOffer(tx as never, { ...input, code: 'FREE' })).rejects.toThrow(
      /small booking/,
    );
  });
});

describe('venue approval enforcement', () => {
  it('refuses public bookings at a venue that is not approved', async () => {
    const tx = {
      $queryRaw: vi.fn(),
      slot: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 's1',
            courtId: 'c1',
            blocked: false,
            booking: null,
            reservation: null,
            startsAt: new Date(Date.now() + 86400000),
            endsAt: new Date(Date.now() + 90000000),
            price: 150000,
            court: {
              active: true,
              venueId: 'v1',
              sportId: 'futsal',
              name: 'Court',
              venue: { status: 'SUBMITTED' },
            },
          },
        ]),
      },
      booking: { create: vi.fn() },
    };
    const db = {
      booking: { findUnique: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    } as unknown as Database;
    const redis = { set: vi.fn().mockResolvedValue('OK'), eval: vi.fn() } as unknown as Redis;
    const catalog = { expire: vi.fn() } as unknown as CatalogService;
    await expect(
      new BookingService(db, redis, catalog).create(
        'player',
        { slotId: '61742712-4430-4ace-a763-224e1e952bb2', equipment: [] },
        'b582024e-e3f1-4ea0-9d7c-84ac6dfd5601',
      ),
    ).rejects.toThrow(/not accepting bookings/);
    expect(tx.booking.create).not.toHaveBeenCalled();
  });
  it('lists only approved venues publicly, while owners see their own drafts', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const catalog = new CatalogService({ venue: { findMany } } as unknown as Database);
    await catalog.venues();
    expect(findMany.mock.calls[0]?.[0].where).toMatchObject({ status: 'APPROVED' });
    await catalog.venues(undefined, undefined, 'owner-1');
    expect(findMany.mock.calls[1]?.[0].where).toEqual({ ownerId: 'owner-1' });
  });
  it('allows only valid review transitions', async () => {
    const tx = {
      $queryRaw: vi.fn(),
      venue: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'v1',
          status: 'DRAFT',
          courts: [],
          ownerId: 'o',
          owner: { role: 'PLAYER' },
        }),
        update: vi.fn(),
      },
    };
    const db = {
      $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    } as unknown as Database;
    const service = new VenueReviewService(db, { plan: vi.fn() } as unknown as SlotPlanner);
    await expect(service.transition(identity(), 'v1', 'approve')).rejects.toThrow(/cannot move/);
    tx.venue.findUnique.mockResolvedValue({
      id: 'v1',
      status: 'UNDER_REVIEW',
      courts: [],
      openingHour: null,
      ownerId: 'o',
      owner: { role: 'PLAYER' },
    });
    await expect(service.transition(identity(), 'v1', 'approve')).rejects.toThrow(
      /active court and opening hours/,
    );
    await expect(service.transition(identity(), 'v1', 'reject')).rejects.toThrow(
      /reason is required/,
    );
    expect(tx.venue.update).not.toHaveBeenCalled();
  });
});

describe('venue application input', () => {
  const application = {
    name: 'Kathmandu Kickers',
    location: 'Baneshwor',
    city: 'Kathmandu',
    latitude: 27.6915,
    longitude: 85.342,
    openingHour: 6,
    closingHour: 22,
    courts: [{ name: 'Court 1', sportId: 'futsal', format: '5A', basePrice: 150000 }],
    details: {
      businessName: 'Kathmandu Kickers Pvt. Ltd.',
      contactName: 'Sita Gurung',
      contactPhone: '9812345678',
      address: 'New Baneshwor',
      settlementMethod: 'ESEWA',
      settlementAccountName: 'Kathmandu Kickers',
      settlementAccountLast4: '4821',
    },
  };
  it('accepts owner identity only on the staff onboarding schema', () => {
    const staff = { ...application, ownerName: 'Sita Gurung', ownerPhone: '9812345678' };
    expect(staffApplicationSchema.parse(staff).ownerPhone).toBe('+9779812345678');
    expect(() => applicationSchema.parse(staff)).toThrow(/Unrecognized key/);
    expect(applicationSchema.parse(application).name).toBe('Kathmandu Kickers');
  });
  it('rejects bad hours, coordinates outside Nepal and full account numbers', () => {
    expect(() =>
      applicationSchema.parse({ ...application, openingHour: 22, closingHour: 6 }),
    ).toThrow(/Closing time/);
    expect(() =>
      applicationSchema.parse({ ...application, latitude: 85.342, longitude: 27.6915 }),
    ).toThrow();
    expect(() =>
      applicationSchema.parse({
        ...application,
        details: { ...application.details, settlementAccountLast4: '0012345678' },
      }),
    ).toThrow(/last 4/);
  });
  it('identifies documents by content, not by the uploaded file name or type', () => {
    expect(sniffDocument(Buffer.from('%PDF-1.7 ...'))).toBe('application/pdf');
    expect(sniffDocument(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffDocument(Buffer.from('<html><script>'))).toBeNull();
  });
});

describe('push campaigns', () => {
  it('excludes suspended and opted-out people from every audience', () => {
    for (const audience of [
      { type: 'ALL' },
      { type: 'VENUE_OWNERS' },
      { type: 'NO_BOOKINGS' },
      { type: 'NEW_USERS', days: 7 },
    ] as const)
      expect(audienceWhere(audience)).toMatchObject({
        suspendedAt: null,
        marketingPushOptOut: false,
      });
  });
  it('fans out only campaigns it claimed, so a scheduled campaign runs once', async () => {
    const dispatcher = new CampaignDispatcher({} as Database);
    const claim = vi.spyOn(dispatcher, 'claim').mockResolvedValueOnce('c1').mockResolvedValue(null);
    const fanOut = vi.spyOn(dispatcher, 'fanOut').mockResolvedValue();
    // Two overlapping ticks in one process: the second is a no-op while the first runs.
    const [first, second] = await Promise.all([dispatcher.tick(), dispatcher.tick()]);
    expect(first + second).toBe(1);
    expect(fanOut).toHaveBeenCalledTimes(1);
    expect(fanOut).toHaveBeenCalledWith('c1');
    expect(claim).toHaveBeenCalledTimes(2);
  });
  it('requires a second approver for large audiences and blocks duplicate sends', async () => {
    const campaign = {
      id: 'c1',
      status: 'PENDING_APPROVAL',
      createdById: 'super-a',
      title: 'Hi',
      body: 'There',
      audience: { type: 'ALL' },
    };
    const tx = {
      $queryRaw: vi.fn(),
      notificationCampaign: {
        findUnique: vi.fn().mockResolvedValue(campaign),
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn(({ data }: { data: object }) => Promise.resolve({ ...campaign, ...data })),
      },
      auditEvent: { create: vi.fn() },
    };
    const db = {
      $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
      user: { count: vi.fn().mockResolvedValue(5000) },
    } as unknown as Database;
    const settings = { get: vi.fn().mockResolvedValue(2000) } as unknown as PlatformSettings;
    const service = new CampaignService(db, settings);
    await expect(
      service.approve(identity(), 'c1', { scheduledAt: null, allowDuplicate: false }),
    ).rejects.toThrow(/different staff member/);
    tx.notificationCampaign.findFirst.mockResolvedValue({ name: 'Earlier' });
    await expect(
      service.approve(identity({ id: 'other' }), 'c1', {
        scheduledAt: null,
        allowDuplicate: false,
      }),
    ).rejects.toThrow(/identical campaign/);
    await service.approve(identity({ id: 'other' }), 'c1', {
      scheduledAt: null,
      allowDuplicate: true,
      reason: 'Resend after outage',
    });
    expect(tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'campaign.approved', reason: 'Resend after outage' }),
    });
  });
});

describe('exports', () => {
  it('neutralizes spreadsheet formulas', () => {
    expect(csv([['=HYPERLINK("x")', '+1', 'ok', null]])).toBe(`"'=HYPERLINK(""x"")","'+1","ok",""`);
  });
});
