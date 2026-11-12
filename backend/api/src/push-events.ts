import type { Prisma } from '@prisma/client';

export const PUSH_TYPES = [
  'booking_confirmed',
  'booking_cancelled',
  'payment_verified',
  'booking_reminder',
  'match_reminder',
  'team_invitation',
  'chat_message',
  'tournament_update',
  'venue_status',
  'campaign',
  'test',
] as const;
export type PushType = (typeof PUSH_TYPES)[number];
export type PushEvent = {
  userId: string;
  reference: string;
  type: PushType;
  targetId: string;
  title: string;
  body: string;
};

/** Call inside the workflow's transaction: nothing is sent until it commits.
 * reference must be a stable event key, never an attempt/request identifier.
 * title/body must be generic: no chat content, pass secrets or payment identifiers.
 */
export async function enqueuePush(tx: Prisma.TransactionClient, event: PushEvent) {
  const notification = await tx.notification.upsert({
    where: { reference: event.reference },
    update: { type: event.type, targetId: event.targetId, title: event.title, body: event.body },
    create: { ...event, createdAt: new Date() },
  });
  // An old notification with the same reference must never be redirected to a different user.
  if (notification.userId !== event.userId) throw new Error('Notification recipient mismatch');
  await tx.pushOutbox.upsert({
    where: { notificationId: notification.id },
    update: {},
    create: {
      notificationId: notification.id,
      expiresAt: new Date(
        Date.now() + (event.type.endsWith('_reminder') ? 2 * 3600000 : 24 * 3600000),
      ),
    },
  });
  return notification;
}
