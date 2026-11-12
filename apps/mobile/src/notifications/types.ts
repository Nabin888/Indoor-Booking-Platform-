export type PushPermission = 'unavailable' | 'not-requested' | 'denied' | 'granted';
export type PushState = {
  configured: boolean;
  permission: PushPermission;
  registered: boolean;
  error: string | null;
};
import { parseDeepLink } from '@kheldim/domain';

export type PushData = {
  userId: string;
  type: string;
  targetId: string;
  notificationId: string;
  /** Campaign destination; kept only if it is on the shared in-app allowlist. */
  link?: string;
};
export type Installation = { installationId: string; installationSecret: string };
export const PUSH_CHANNEL = 'kheldim-updates';
export const EMPTY_PUSH_STATE: PushState = {
  configured: false,
  permission: 'unavailable',
  registered: false,
  error: null,
};
export function parsePushData(value: unknown): PushData | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  const validId = (id: unknown): id is string =>
    typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id);
  if (
    !validId(data.userId) ||
    !validId(data.targetId) ||
    !validId(data.notificationId) ||
    typeof data.type !== 'string' ||
    data.type.length > 64
  )
    return null;
  return {
    userId: data.userId,
    targetId: data.targetId,
    notificationId: data.notificationId,
    type: data.type,
    ...(typeof data.link === 'string' && parseDeepLink(data.link) ? { link: data.link } : {}),
  };
}
// Only allow existing app destinations. A payload URL or screen name is never trusted.
export function pushDestination(
  data: PushData,
  currentUserId: string | null,
): { pathname: string; params?: Record<string, string> } | null {
  if (currentUserId !== data.userId) return null;
  if (
    ['booking_confirmed', 'booking_cancelled', 'payment_verified', 'booking_reminder'].includes(
      data.type,
    )
  )
    return { pathname: '/booking/[id]', params: { id: data.targetId } };
  if (data.type === 'chat_message')
    return { pathname: '/chat/[id]', params: { id: data.targetId } };
  if (data.type === 'team_invitation') return { pathname: '/teams' };
  if (data.type === 'match_reminder') return { pathname: '/community' };
  if (data.type === 'venue_status') return { pathname: '/owner' };
  if (data.type === 'campaign' && data.link)
    return parseDeepLink(data.link) ?? { pathname: '/account/notifications' };
  return { pathname: '/account/notifications' };
}
export function pushPresentation(type: string) {
  const titles: Record<string, string> = {
    booking_confirmed: 'Booking confirmed',
    booking_cancelled: 'Booking cancelled',
    payment_verified: 'Payment update',
    booking_reminder: 'Your game starts soon',
    match_reminder: 'Match reminder',
    team_invitation: 'Team invitation',
    chat_message: 'New team message',
    tournament_update: 'Tournament update',
    venue_status: 'Venue update',
    campaign: 'Kheldim',
    test: 'Kheldim push test',
  };
  return { title: titles[type] ?? 'Kheldim update', body: 'Open Kheldim to view this update.' };
}
