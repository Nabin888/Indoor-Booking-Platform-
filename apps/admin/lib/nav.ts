import type { Permission } from '@kheldim/domain';
import type { IconName } from '@/components/icons';

export type NavItem = { href: string; label: string; icon: IconName; permission: Permission };
/** Navigation only. Hiding an entry is a convenience; the API enforces every permission. */
export const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Operate',
    items: [
      { href: '/', label: 'Overview', icon: 'grid', permission: 'overview.view' },
      { href: '/venues', label: 'Venues', icon: 'building', permission: 'venues.view' },
      { href: '/bookings', label: 'Bookings', icon: 'calendar', permission: 'bookings.view' },
      { href: '/users', label: 'Customers', icon: 'users', permission: 'users.view' },
      { href: '/teams', label: 'Teams', icon: 'shield', permission: 'teams.view' },
    ],
  },
  {
    group: 'Money',
    items: [
      { href: '/finance', label: 'Payments & finance', icon: 'wallet', permission: 'finance.view' },
      { href: '/refunds', label: 'Refunds', icon: 'refund', permission: 'refunds.review' },
    ],
  },
  {
    group: 'Grow',
    items: [
      { href: '/offers', label: 'Offers & coupons', icon: 'ticket', permission: 'offers.view' },
      { href: '/campaigns', label: 'Push campaigns', icon: 'bell', permission: 'campaigns.create' },
      {
        href: '/announcements',
        label: 'Announcements',
        icon: 'megaphone',
        permission: 'announcements.manage',
      },
    ],
  },
  {
    group: 'Control',
    items: [
      { href: '/staff', label: 'Staff & permissions', icon: 'key', permission: 'admin.users.view' },
      { href: '/audit', label: 'Audit logs', icon: 'scroll', permission: 'audit_logs.view' },
      { href: '/system', label: 'System health', icon: 'pulse', permission: 'system.health.view' },
      {
        href: '/settings',
        label: 'Platform settings',
        icon: 'sliders',
        permission: 'platform.settings.manage',
      },
    ],
  },
];
export const LABELS: Record<string, string> = Object.fromEntries(
  NAV.flatMap((g) => g.items.map((i) => [i.href.slice(1), i.label])),
);
LABELS.account = 'My account';
LABELS.new = 'New';
