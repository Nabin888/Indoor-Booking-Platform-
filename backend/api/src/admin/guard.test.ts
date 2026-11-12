import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import type Redis from 'ioredis';
import type { Database } from '../core';
import { ADMIN, ADMIN_PUBLIC, AdminGuard, PERMISSIONS } from './guard';
import { adminControllers } from './module';
import { StaffController } from './staff';
import { AdminRefundsController, AdminFinanceController } from './operations';
import { SettingsController } from './settings';
import { AdminVenuesController } from './venues';
import { CatalogController } from '../catalog';

beforeAll(() => vi.stubEnv('ADMIN_ENCRYPTION_KEY', 'test-only-admin-encryption-key-0123456789'));
afterAll(() => vi.unstubAllEnvs());

type Session = {
  id: string;
  revokedAt: Date | null;
  expiresAt: Date;
  lastSeenAt: Date;
  stepUpAt: Date | null;
  admin: {
    id: string;
    email: string;
    name: string;
    role: string;
    status: string;
    permissions: string[];
  };
};
function session(overrides: Partial<Session> = {}, admin: Partial<Session['admin']> = {}): Session {
  return {
    id: 'session-1',
    revokedAt: null,
    expiresAt: new Date(Date.now() + 3600000),
    lastSeenAt: new Date(),
    stepUpAt: null,
    ...overrides,
    admin: {
      id: 'admin-1',
      email: 'a@k.np',
      name: 'A',
      role: 'SPECIALIST_ADMIN',
      status: 'ACTIVE',
      permissions: [],
      ...admin,
    },
  };
}
function setup(row: Session | null) {
  const db = {
    adminSession: { findUnique: vi.fn().mockResolvedValue(row), update: vi.fn() },
  } as unknown as Database;
  const redis = { incr: vi.fn().mockResolvedValue(1), expire: vi.fn() } as unknown as Redis;
  return { guard: new AdminGuard(new Reflector(), db, redis), db };
}
function context(
  controller: object,
  method: string,
  headers: Record<string, string> = { authorization: `Bearer ${'t'.repeat(43)}` },
) {
  const request: Record<string, unknown> = { headers };
  const handler = (controller as { prototype: Record<string, unknown> }).prototype[
    method
  ] as () => void;
  return {
    request,
    ctx: {
      getHandler: () => handler,
      getClass: () => controller,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext,
  };
}
const reason = (error: unknown) =>
  (error as { getResponse?: () => { reason?: string } }).getResponse?.().reason;

describe('admin guard', () => {
  it('ignores customer routes entirely', async () => {
    const { guard, db } = setup(null);
    await expect(guard.canActivate(context(CatalogController, 'venues').ctx)).resolves.toBe(true);
    expect(db.adminSession.findUnique).not.toHaveBeenCalled();
  });
  it('is unavailable until the server has an admin key', async () => {
    vi.stubEnv('ADMIN_ENCRYPTION_KEY', '');
    try {
      const { guard } = setup(session());
      await expect(guard.canActivate(context(StaffController, 'list').ctx)).rejects.toMatchObject({
        status: 503,
      });
    } finally {
      vi.stubEnv('ADMIN_ENCRYPTION_KEY', 'test-only-admin-encryption-key-0123456789');
    }
  });
  it('rejects requests without a session token', async () => {
    const { guard } = setup(session());
    await expect(guard.canActivate(context(StaffController, 'list', {}).ctx)).rejects.toMatchObject(
      { status: 401 },
    );
  });
  it('rejects revoked, expired, idle and suspended sessions', async () => {
    for (const row of [
      session({ revokedAt: new Date() }),
      session({ expiresAt: new Date(Date.now() - 1) }),
      session({ lastSeenAt: new Date(Date.now() - 31 * 60000) }),
      session({}, { status: 'SUSPENDED', role: 'SUPER_ADMIN' }),
    ]) {
      const { guard } = setup(row);
      await expect(guard.canActivate(context(StaffController, 'list').ctx)).rejects.toMatchObject({
        status: 401,
      });
    }
  });
  it('stops a specialist calling privileged endpoints directly', async () => {
    const specialist = session({}, { permissions: ['venues.view', 'bookings.view'] });
    for (const [controller, method] of [
      [StaffController, 'invite'],
      [StaffController, 'update'],
      [AdminRefundsController, 'approve'],
      [AdminFinanceController, 'export'],
      [SettingsController, 'set'],
      [AdminVenuesController, 'approve'],
    ] as const) {
      const { guard } = setup(specialist);
      const error = await guard.canActivate(context(controller, method).ctx).catch((e) => e);
      expect(error).toMatchObject({ status: 403 });
      expect(reason(error)).toBe('PERMISSION_DENIED');
    }
  });
  it('never lets a stored super-only grant reach a Platform Manager', async () => {
    const { guard } = setup(
      session(
        { stepUpAt: new Date() },
        { role: 'PLATFORM_MANAGER', permissions: ['platform.settings.manage'] },
      ),
    );
    await expect(guard.canActivate(context(SettingsController, 'set').ctx)).rejects.toMatchObject({
      status: 403,
    });
  });
  it('requires a recent MFA step-up for sensitive actions', async () => {
    const stale = session({ stepUpAt: new Date(Date.now() - 11 * 60000) }, { role: 'SUPER_ADMIN' });
    const { guard } = setup(stale);
    const error = await guard.canActivate(context(SettingsController, 'set').ctx).catch((e) => e);
    expect(reason(error)).toBe('STEP_UP_REQUIRED');
    const fresh = setup(session({ stepUpAt: new Date() }, { role: 'SUPER_ADMIN' }));
    await expect(fresh.guard.canActivate(context(SettingsController, 'set').ctx)).resolves.toBe(
      true,
    );
  });
  it('attaches the staff identity with effective permissions', async () => {
    const { guard } = setup(
      session({}, { permissions: ['venues.view', 'platform.settings.manage'] }),
    );
    const { ctx, request } = context(AdminVenuesController, 'list');
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request.admin).toMatchObject({
      id: 'admin-1',
      role: 'SPECIALIST_ADMIN',
      permissions: ['venues.view'],
    });
  });
});

describe('admin route coverage', () => {
  it('declares a permission (or explicit public access) on every admin endpoint', () => {
    const reflector = new Reflector();
    const missing: string[] = [];
    let checked = 0;
    for (const controller of adminControllers) {
      if (!Reflect.getMetadata(ADMIN, controller)) continue;
      const proto = controller.prototype as unknown as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const handler = proto[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        if (
          Reflect.getMetadata(PATH_METADATA, handler) === undefined ||
          Reflect.getMetadata(METHOD_METADATA, handler) === undefined
        )
          continue;
        checked++;
        const permissions = reflector.getAllAndOverride<string[]>(PERMISSIONS, [
          handler as () => void,
          controller,
        ]);
        const open = reflector.getAllAndOverride<boolean>(ADMIN_PUBLIC, [
          handler as () => void,
          controller,
        ]);
        if (!permissions?.length && !open) missing.push(`${controller.name}.${name}`);
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect(missing).toEqual([]);
  });
});
