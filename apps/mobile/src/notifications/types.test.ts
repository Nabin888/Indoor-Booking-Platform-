import { describe, expect, it } from 'vitest';
import { parsePushData, pushDestination, pushPresentation } from './types';
const payload = {
  userId: 'user-a',
  type: 'booking_confirmed',
  targetId: 'booking-1',
  notificationId: 'event-1',
};
describe('notification payloads and navigation', () => {
  it('opens an owned booking using an existing route', () => {
    expect(pushDestination(payload, 'user-a')).toEqual({
      pathname: '/booking/[id]',
      params: { id: 'booking-1' },
    });
  });
  it('rejects other accounts and signed-out sessions', () => {
    expect(pushDestination(payload, 'user-b')).toBeNull();
    expect(pushDestination(payload, null)).toBeNull();
  });
  it('rejects injected links and malformed fields', () => {
    expect(parsePushData({ ...payload, targetId: '../../payment' })).toBeNull();
    expect(parsePushData({ ...payload, userId: {} })).toBeNull();
    expect(parsePushData(null)).toBeNull();
    expect(parsePushData({ ...payload, url: 'https://evil.example', screen: '/payment' })).toEqual(
      payload,
    );
  });
  it('uses chat and team flows, with neutral fallback for unimplemented destinations', () => {
    expect(pushDestination({ ...payload, type: 'chat_message' }, 'user-a')?.pathname).toBe(
      '/chat/[id]',
    );
    expect(pushDestination({ ...payload, type: 'team_invitation' }, 'user-a')?.pathname).toBe(
      '/teams',
    );
    expect(pushDestination({ ...payload, type: 'tournament_update' }, 'user-a')?.pathname).toBe(
      '/account/notifications',
    );
    expect(pushDestination({ ...payload, type: 'untrusted-type' }, 'user-a')?.pathname).toBe(
      '/account/notifications',
    );
  });
  it('foreground content never includes raw chat text, pass credentials or arbitrary titles', () => {
    expect(pushPresentation('chat_message')).toEqual({
      title: 'New team message',
      body: 'Open Kheldim to view this update.',
    });
  });
  it('opens campaign links only when they are on the in-app allowlist', () => {
    const campaign = { ...payload, type: 'campaign', targetId: 'campaign-1' };
    expect(
      pushDestination(parsePushData({ ...campaign, link: '/venue/royal-futsal' })!, 'user-a'),
    ).toEqual({
      pathname: '/venue/[id]',
      params: { id: 'royal-futsal' },
    });
    // A link outside the allowlist is dropped while parsing, so the app falls back safely.
    const unsafe = parsePushData({ ...campaign, link: 'https://evil.example/pay' });
    expect(unsafe).toEqual(campaign);
    expect(pushDestination(unsafe!, 'user-a')).toEqual({ pathname: '/account/notifications' });
    expect(pushDestination({ ...payload, type: 'venue_status' }, 'user-a')).toEqual({
      pathname: '/owner',
    });
  });
});
