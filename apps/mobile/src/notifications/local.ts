import type * as Notifications from 'expo-notifications';

export function localNotifications(): typeof Notifications {
  // Native modules remain lazy so web and older development clients fail safely.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-notifications') as typeof Notifications;
}
