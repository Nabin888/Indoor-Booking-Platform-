// Shared by the API (enforcement) and the admin portal (navigation only).
// The portal never decides access: every admin endpoint checks these on the server.

export const ADMIN_ROLES = ['SUPER_ADMIN', 'PLATFORM_MANAGER', 'SPECIALIST_ADMIN'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];
export const ADMIN_STATUSES = ['INVITED', 'ACTIVE', 'SUSPENDED'] as const;
export type AdminStatus = (typeof ADMIN_STATUSES)[number];

type PermissionInfo = {
  label: string;
  group: string;
  /** Only a Super Admin holds it; it can never be granted to another role. */
  superOnly?: boolean;
};
export const PERMISSIONS = {
  'overview.view': { label: 'View the command center', group: 'Overview' },
  'analytics.view': { label: 'View analytics and reports', group: 'Overview' },
  'admin.users.view': { label: 'View staff accounts', group: 'Staff' },
  'admin.users.manage': { label: 'Invite, suspend and reset staff', group: 'Staff' },
  'admin.roles.manage': {
    label: 'Change staff roles and Super Admins',
    group: 'Staff',
    superOnly: true,
  },
  'users.view': { label: 'View customers', group: 'Customers' },
  'users.manage': { label: 'Suspend or reactivate customers', group: 'Customers' },
  'teams.view': { label: 'View teams', group: 'Customers' },
  'venues.view': { label: 'View venues and applications', group: 'Venues' },
  'venues.review': { label: 'Review applications and request changes', group: 'Venues' },
  'venues.approve': { label: 'Approve or reject venues', group: 'Venues' },
  'venues.suspend': { label: 'Suspend or reactivate venues', group: 'Venues' },
  'venues.documents.view': { label: 'Open venue verification documents', group: 'Venues' },
  'bookings.view': { label: 'View bookings', group: 'Bookings' },
  'bookings.manage': { label: 'Re-verify payments and manage bookings', group: 'Bookings' },
  'finance.view': { label: 'View payments, commission and settlements', group: 'Finance' },
  'finance.export': { label: 'Export financial reports', group: 'Finance' },
  'refunds.review': { label: 'Open refund requests', group: 'Finance' },
  'refunds.approve': { label: 'Approve and complete refunds', group: 'Finance' },
  'offers.view': { label: 'View offers and coupons', group: 'Marketing' },
  'offers.manage': { label: 'Create and change offers', group: 'Marketing' },
  'campaigns.create': { label: 'Draft push campaigns', group: 'Marketing' },
  'campaigns.publish': { label: 'Approve, schedule and send campaigns', group: 'Marketing' },
  'announcements.manage': { label: 'Manage announcements and banners', group: 'Marketing' },
  'audit_logs.view': { label: 'View audit logs', group: 'Security' },
  'system.health.view': { label: 'View system health', group: 'Security' },
  'platform.settings.manage': {
    label: 'Change platform settings and emergency controls',
    group: 'Security',
    superOnly: true,
  },
} as const satisfies Record<string, PermissionInfo>;
export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];
export const isPermission = (value: string): value is Permission => value in PERMISSIONS;

/** Starting points offered when staff are invited. Grants remain individually editable. */
export const PERMISSION_PRESETS = {
  PLATFORM_MANAGER: [
    'overview.view',
    'analytics.view',
    'admin.users.view',
    'users.view',
    'teams.view',
    'venues.view',
    'venues.review',
    'venues.approve',
    'bookings.view',
    'bookings.manage',
    'refunds.review',
    'offers.view',
    'campaigns.create',
    'campaigns.publish',
    'announcements.manage',
    'system.health.view',
  ],
  VENUE_VERIFICATION: ['overview.view', 'venues.view', 'venues.review', 'venues.documents.view'],
  MARKETING: ['overview.view', 'offers.view', 'campaigns.create', 'announcements.manage'],
  FINANCE: ['overview.view', 'bookings.view', 'finance.view', 'finance.export', 'refunds.review'],
  SUPPORT: ['overview.view', 'users.view', 'teams.view', 'bookings.view', 'refunds.review'],
} as const satisfies Record<string, readonly Permission[]>;
export type PermissionPreset = keyof typeof PERMISSION_PRESETS;

/** Permissions that may be stored for a role. Super-only permissions are never delegable. */
export function assignablePermissions(role: AdminRole): Permission[] {
  return role === 'SUPER_ADMIN'
    ? ALL_PERMISSIONS
    : ALL_PERMISSIONS.filter((p) => !(PERMISSIONS[p] as PermissionInfo).superOnly);
}
export function effectivePermissions(role: AdminRole, granted: readonly string[]): Permission[] {
  if (role === 'SUPER_ADMIN') return ALL_PERMISSIONS;
  const allowed = new Set(assignablePermissions(role));
  return [...new Set(granted)].filter((p): p is Permission => isPermission(p) && allowed.has(p));
}

const rank: Record<AdminRole, number> = {
  SUPER_ADMIN: 3,
  PLATFORM_MANAGER: 2,
  SPECIALIST_ADMIN: 1,
};
export type StaffChange = {
  role?: AdminRole;
  permissions?: readonly string[];
  status?: AdminStatus;
};
/**
 * Returns a reason when `actor` may not apply `change` to `target` (undefined = allowed).
 * Last-Super-Admin protection needs a database count and is enforced in the API transaction.
 */
export function staffChangeDenied(
  actor: { id: string; role: AdminRole; permissions: readonly Permission[] },
  target: { id: string; role: AdminRole } | null,
  change: StaffChange,
): string | undefined {
  if (!actor.permissions.includes('admin.users.manage'))
    return 'You do not have permission to manage staff.';
  if (target && target.id === actor.id)
    return 'You cannot change your own role, permissions or status.';
  const superAdmin = actor.role === 'SUPER_ADMIN';
  if (target && !superAdmin && rank[target.role] >= rank[actor.role])
    return 'Only a Super Admin can manage staff at your level or above.';
  const nextRole = change.role ?? target?.role;
  if (target && change.role && change.role !== target.role && !superAdmin)
    return 'Only a Super Admin can change roles.';
  if (nextRole && !superAdmin && rank[nextRole] >= rank[actor.role])
    return 'Only a Super Admin can create staff at your level or above.';
  if (change.permissions) {
    const unknown = change.permissions.find((p) => !isPermission(p));
    if (unknown) return `Unknown permission: ${unknown}`;
    const allowed = new Set(assignablePermissions(nextRole ?? 'SPECIALIST_ADMIN'));
    const blocked = change.permissions.find((p) => !allowed.has(p as Permission));
    if (blocked) return `${blocked} cannot be granted to this role.`;
    // Delegation never exceeds the delegator's own access.
    const beyond = change.permissions.find((p) => !actor.permissions.includes(p as Permission));
    if (beyond) return `You cannot grant ${beyond} because you do not hold it.`;
  }
  return undefined;
}

/** In-app destinations a campaign, banner or offer may open. URLs from content are never trusted. */
const DEEP_LINKS = [
  { pattern: /^\/$/, pathname: '/' },
  { pattern: /^\/book$/, pathname: '/book' },
  { pattern: /^\/store$/, pathname: '/store' },
  { pattern: /^\/explore$/, pathname: '/explore' },
  { pattern: /^\/community$/, pathname: '/community' },
  { pattern: /^\/bookings$/, pathname: '/bookings' },
  { pattern: /^\/teams$/, pathname: '/teams' },
  { pattern: /^\/notifications$/, pathname: '/account/notifications' },
  { pattern: /^\/venue\/([a-z0-9][a-z0-9-]{0,99})$/, pathname: '/venue/[id]' },
  { pattern: /^\/sport\/([a-z0-9][a-z0-9-]{0,49})$/, pathname: '/sport/[id]' },
] as const;
export const DEEP_LINK_EXAMPLES = [
  '/',
  '/book',
  '/store',
  '/explore',
  '/community',
  '/bookings',
  '/teams',
  '/notifications',
  '/venue/<venue-id>',
  '/sport/<sport-id>',
];
export function parseDeepLink(
  link: string,
): { pathname: string; params?: Record<string, string> } | null {
  if (typeof link !== 'string' || link.length > 160) return null;
  for (const entry of DEEP_LINKS) {
    const match = entry.pattern.exec(link);
    if (match)
      return match[1]
        ? { pathname: entry.pathname, params: { id: match[1] } }
        : { pathname: entry.pathname };
  }
  return null;
}
