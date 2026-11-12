import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  assignablePermissions,
  discountedQuote,
  effectivePermissions,
  parseDeepLink,
  PERMISSION_PRESETS,
  quote,
  staffChangeDenied,
  type Permission,
} from './index';

const superAdmin = { id: 'super', role: 'SUPER_ADMIN' as const, permissions: ALL_PERMISSIONS };
const manager = {
  id: 'manager',
  role: 'PLATFORM_MANAGER' as const,
  permissions: [...PERMISSION_PRESETS.PLATFORM_MANAGER, 'admin.users.manage'] as Permission[],
};

describe('admin permission registry', () => {
  it('gives Super Admins everything and nobody else the super-only permissions', () => {
    expect(effectivePermissions('SUPER_ADMIN', [])).toEqual(ALL_PERMISSIONS);
    expect(assignablePermissions('PLATFORM_MANAGER')).not.toContain('admin.roles.manage');
    expect(assignablePermissions('SPECIALIST_ADMIN')).not.toContain('platform.settings.manage');
    // Even a stored grant cannot smuggle a super-only permission into a lower role.
    expect(
      effectivePermissions('PLATFORM_MANAGER', [
        'admin.roles.manage',
        'platform.settings.manage',
        'venues.view',
      ]),
    ).toEqual(['venues.view']);
    expect(effectivePermissions('SPECIALIST_ADMIN', ['not.a.permission', 'finance.view'])).toEqual([
      'finance.view',
    ]);
  });
  it('keeps every preset inside the registry and free of super-only permissions', () => {
    for (const preset of Object.values(PERMISSION_PRESETS))
      for (const permission of preset)
        expect(assignablePermissions('SPECIALIST_ADMIN')).toContain(permission);
  });
});

describe('staff change rules', () => {
  it('stops a Platform Manager from changing a Super Admin', () => {
    expect(
      staffChangeDenied(
        manager,
        { id: 'super', role: 'SUPER_ADMIN' },
        { role: 'SPECIALIST_ADMIN' },
      ),
    ).toMatch(/Only a Super Admin/);
    expect(
      staffChangeDenied(manager, { id: 'super', role: 'SUPER_ADMIN' }, { status: 'SUSPENDED' }),
    ).toMatch(/Only a Super Admin/);
  });
  it('stops anyone, including a Super Admin, from changing their own access', () => {
    expect(
      staffChangeDenied(
        superAdmin,
        { id: 'super', role: 'SUPER_ADMIN' },
        { role: 'PLATFORM_MANAGER' },
      ),
    ).toMatch(/your own/);
    expect(
      staffChangeDenied(
        manager,
        { id: 'manager', role: 'PLATFORM_MANAGER' },
        { permissions: ['finance.view'] },
      ),
    ).toMatch(/your own/);
  });
  it('lets a manager invite a specialist only with permissions the manager holds', () => {
    expect(
      staffChangeDenied(manager, null, { role: 'SPECIALIST_ADMIN', permissions: ['venues.view'] }),
    ).toBeUndefined();
    expect(
      staffChangeDenied(manager, null, {
        role: 'SPECIALIST_ADMIN',
        permissions: ['finance.export'],
      }),
    ).toMatch(/do not hold/);
    expect(staffChangeDenied(manager, null, { role: 'PLATFORM_MANAGER', permissions: [] })).toMatch(
      /Only a Super Admin/,
    );
    expect(staffChangeDenied(manager, null, { role: 'SUPER_ADMIN' })).toMatch(/Only a Super Admin/);
  });
  it('lets a manager adjust a specialist but not change their role', () => {
    const specialist = { id: 'spec', role: 'SPECIALIST_ADMIN' as const };
    expect(
      staffChangeDenied(manager, specialist, { permissions: ['venues.view', 'venues.review'] }),
    ).toBeUndefined();
    expect(staffChangeDenied(manager, specialist, { role: 'PLATFORM_MANAGER' })).toMatch(
      /Only a Super Admin/,
    );
  });
  it('requires staff-management permission at all', () => {
    const specialist = {
      id: 'spec',
      role: 'SPECIALIST_ADMIN' as const,
      permissions: ['venues.view'] as Permission[],
    };
    expect(
      staffChangeDenied(specialist, null, { role: 'SPECIALIST_ADMIN', permissions: [] }),
    ).toMatch(/permission/);
  });
  it('refuses unknown and super-only permissions, even from a Super Admin', () => {
    expect(
      staffChangeDenied(superAdmin, null, { role: 'SPECIALIST_ADMIN', permissions: ['root'] }),
    ).toMatch(/Unknown/);
    expect(
      staffChangeDenied(superAdmin, null, {
        role: 'PLATFORM_MANAGER',
        permissions: ['platform.settings.manage'],
      }),
    ).toMatch(/cannot be granted/);
  });
});

describe('deep links', () => {
  it('maps allowlisted destinations to app routes', () => {
    expect(parseDeepLink('/book')).toEqual({ pathname: '/book' });
    expect(parseDeepLink('/venue/royal-futsal-arena')).toEqual({
      pathname: '/venue/[id]',
      params: { id: 'royal-futsal-arena' },
    });
    expect(parseDeepLink('/notifications')).toEqual({ pathname: '/account/notifications' });
  });
  it('rejects anything else', () => {
    for (const link of [
      'https://evil.example',
      '//evil.example',
      'javascript:alert(1)',
      '/venue/../admin',
      '/venue/',
      '/payment',
      '/BOOK',
      '/book?x=1',
    ])
      expect(parseDeepLink(link)).toBeNull();
  });
});

describe('discounts and commission', () => {
  it('keeps the commission basis and lets the platform absorb a platform-funded discount', () => {
    const base = quote(200000, 30000, 800, 1000);
    const result = discountedQuote(200000, 30000, 800, 1000, 50000, 'PLATFORM');
    expect(result.total).toBe(180000);
    expect(result.commission).toBe(base.commission - 50000);
    // The venue receives exactly what it would have without the offer.
    expect(result.venueSettlement).toBe(base.venueSettlement);
    expect(result.advance + result.remaining).toBe(result.total);
  });
  it('lets the venue absorb a venue-funded discount without changing commission', () => {
    const base = quote(200000, 0, 800, 1000);
    const result = discountedQuote(200000, 0, 800, 1000, 20000, 'VENUE');
    expect(result.commission).toBe(base.commission);
    expect(result.venueSettlement).toBe(base.venueSettlement - 20000);
  });
  it('never discounts more than the court price', () => {
    expect(() => discountedQuote(10000, 50000, 800, 1000, 10001, 'PLATFORM')).toThrow();
    expect(() => discountedQuote(10000, 0, 800, 1000, -1, 'PLATFORM')).toThrow();
  });
});
