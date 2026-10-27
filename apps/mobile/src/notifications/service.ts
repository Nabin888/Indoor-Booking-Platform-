import { PermissionsAndroid, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { gateway, DEMO } from '../lib/gateway';
import { sessionStorage } from '../lib/session';
import { messagingRuntime } from './firebase';
import { localNotifications } from './local';
import {
  EMPTY_PUSH_STATE,
  PUSH_CHANNEL,
  parsePushData,
  pushPresentation,
  type Installation,
  type PushData,
  type PushPermission,
  type PushState,
} from './types';

const INSTALLATION_KEY = 'kheldim.push.installation.v1';
const OPT_IN_KEY = 'kheldim.push.enabled';
const BOUND_KEY = 'kheldim.push.bound';
const REVOKE_KEY = 'kheldim.push.revoke-pending';
const CLEANUP_KEY = 'kheldim.push.cleanup-pending';
type Runtime = NonNullable<ReturnType<typeof messagingRuntime>>;
let installationPromise: Promise<Installation> | undefined;
let state: PushState = EMPTY_PUSH_STATE;
let serial: Promise<void> = Promise.resolve();
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryCount = 0;
let activeUser: string | null = null;
const observers = new Set<(value: PushState) => void>();
const presented = new Set<string>();
function update(value: Partial<PushState>) {
  state = { ...state, ...value };
  for (const listener of observers) listener(state);
}
async function installation(): Promise<Installation> {
  installationPromise ??= (async () => {
    const raw = await SecureStore.getItemAsync(INSTALLATION_KEY);
    if (raw) {
      try {
        const value = JSON.parse(raw) as Partial<Installation>;
        if (
          typeof value.installationId === 'string' &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            value.installationId,
          ) &&
          typeof value.installationSecret === 'string' &&
          /^[A-Za-z0-9_-]{32,128}$/.test(value.installationSecret)
        )
          return value as Installation;
      } catch {
        /* Replace corrupt local metadata; never log its contents. */
      }
      const runtime = messagingRuntime();
      if (runtime) await runtime.api.deleteToken(runtime.messaging);
    }
    const bytes = await Crypto.getRandomBytesAsync(32);
    const value = {
      installationId: Crypto.randomUUID(),
      installationSecret: Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(''),
    };
    await SecureStore.setItemAsync(INSTALLATION_KEY, JSON.stringify(value));
    return value;
  })();
  try {
    return await installationPromise;
  } catch (error) {
    installationPromise = undefined;
    throw error;
  }
}
function enqueue(action: () => Promise<void>) {
  const work = serial.then(action);
  serial = work.catch(() => undefined);
  return work;
}
async function permission(runtime: Runtime): Promise<PushPermission> {
  if (Platform.OS === 'android') {
    const result = await localNotifications().getPermissionsAsync();
    if (result.granted) return 'granted';
    return result.status === 'undetermined' ? 'not-requested' : 'denied';
  }
  const status = await runtime.api.hasPermission(runtime.messaging);
  if (
    status === runtime.api.AuthorizationStatus.AUTHORIZED ||
    status === runtime.api.AuthorizationStatus.PROVISIONAL
  )
    return 'granted';
  return status === runtime.api.AuthorizationStatus.NOT_DETERMINED ? 'not-requested' : 'denied';
}
async function channel() {
  if (Platform.OS !== 'android') return;
  const api = localNotifications();
  await api.setNotificationChannelAsync(PUSH_CHANNEL, {
    name: 'Booking and game updates',
    importance: api.AndroidImportance.HIGH,
    lockscreenVisibility: api.AndroidNotificationVisibility.PRIVATE,
    sound: 'default',
    vibrationPattern: [0, 200],
  });
}
async function deviceToken(runtime: Runtime) {
  await runtime.api.setAutoInitEnabled(runtime.messaging, true);
  if (Platform.OS === 'ios') {
    await runtime.api.registerDeviceForRemoteMessages(runtime.messaging);
    // APNs registration is asynchronous. Do not claim registration before its token exists.
    for (let attempt = 0; attempt < 12; attempt++) {
      if (await runtime.api.getAPNSToken(runtime.messaging))
        return runtime.api.getToken(runtime.messaging);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error('APNs registration is not ready');
  }
  return runtime.api.getToken(runtime.messaging);
}
function currentUser(userId: string) {
  return activeUser === userId && sessionStorage.get()?.user.id === userId;
}
async function register(runtime: Runtime, userId: string) {
  if (!currentUser(userId)) return;
  const identity = await installation();
  const token = await deviceToken(runtime);
  if (!currentUser(userId)) return;
  await gateway.registerPushDevice({
    ...identity,
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    token,
  });
  if (currentUser(userId)) {
    await SecureStore.setItemAsync(BOUND_KEY, 'true');
    retryCount = 0;
    update({ registered: true, error: null });
  }
}
async function stopRegistration(runtime: Runtime) {
  // Deletion can fail offline. Persist the work so logout is retried on the next
  // foreground/app launch, even when no account is signed in anymore.
  update({ registered: false });
  await SecureStore.setItemAsync(CLEANUP_KEY, 'true');
  await runtime.api.setAutoInitEnabled(runtime.messaging, false);
  await runtime.api.deleteToken(runtime.messaging);
  await localNotifications().dismissAllNotificationsAsync();
  await SecureStore.deleteItemAsync(CLEANUP_KEY);
  update({ registered: false });
}
async function revokeRegistration(runtime: Runtime) {
  await SecureStore.setItemAsync(REVOKE_KEY, 'true');
  try {
    await gateway.revokePushDevice(await installation());
    await SecureStore.deleteItemAsync(REVOKE_KEY);
    await SecureStore.deleteItemAsync(BOUND_KEY);
  } finally {
    await stopRegistration(runtime);
  }
}
function retry(userId: string) {
  clearTimeout(retryTimer);
  if (++retryCount > 5) return;
  retryTimer = setTimeout(
    () => {
      if (currentUser(userId)) void pushClient.syncUser(userId);
    },
    Math.min(300000, 10000 * 2 ** (retryCount - 1)),
  );
}

export const pushClient = {
  observe(
    onState: (state: PushState) => void,
    onOpen: (data: PushData) => void,
    onInbox: () => void,
  ) {
    observers.add(onState);
    const runtime = DEMO ? null : messagingRuntime();
    if (!runtime) {
      update(EMPTY_PUSH_STATE);
      return () => {
        observers.delete(onState);
      };
    }
    const cleanups: Array<() => void> = [];
    let disposed = false;
    const cleanup = () => {
      disposed = true;
      observers.delete(onState);
      for (const release of cleanups.splice(0)) release();
      clearTimeout(retryTimer);
    };
    try {
      update({ configured: true });
      const local = localNotifications();
      local.setNotificationHandler({
        handleNotification: async (notification) => {
          const ownLocal = notification.request.content.data?.kheldimLocal === '1';
          return {
            shouldShowBanner: ownLocal,
            shouldShowList: ownLocal,
            shouldPlaySound: false,
            shouldSetBadge: false,
          };
        },
      });
      const open = (raw: unknown) => {
        const data = parsePushData(raw);
        if (data && !disposed) onOpen(data);
      };
      const unsubscribeMessage = runtime.api.onMessage(runtime.messaging, async (message) => {
        try {
          const data = parsePushData(message.data);
          const userId = sessionStorage.get()?.user.id;
          if (
            disposed ||
            !data ||
            userId !== data.userId ||
            (await SecureStore.getItemAsync(OPT_IN_KEY)) !== 'true'
          )
            return;
          if (disposed || !currentUser(data.userId)) return;
          onInbox();
          if (presented.has(data.notificationId)) return;
          presented.add(data.notificationId);
          if (presented.size > 100) presented.delete(presented.values().next().value!);
          await local.scheduleNotificationAsync({
            identifier: data.notificationId,
            content: { ...pushPresentation(data.type), data: { ...data, kheldimLocal: '1' } },
            trigger: Platform.OS === 'android' ? { channelId: PUSH_CHANNEL } : null,
          });
        } catch {
          update({
            error: 'Could not display this update. Your notification inbox is still available.',
          });
        }
      });
      cleanups.push(unsubscribeMessage);
      const unsubscribeToken = runtime.api.onTokenRefresh(runtime.messaging, () => {
        const userId = sessionStorage.get()?.user.id;
        if (userId) void pushClient.syncUser(userId);
      });
      cleanups.push(unsubscribeToken);
      const unsubscribeOpen = runtime.api.onNotificationOpenedApp(runtime.messaging, (message) =>
        open(message.data),
      );
      cleanups.push(unsubscribeOpen);
      const localOpen = local.addNotificationResponseReceivedListener((response) =>
        open(response.notification.request.content.data),
      );
      cleanups.push(() => localOpen.remove());
      void runtime.api
        .getInitialNotification(runtime.messaging)
        .then((message) => {
          if (message) open(message.data);
        })
        .catch(() => undefined);
      void local
        .getLastNotificationResponseAsync()
        .then((response) => {
          if (response) open(response.notification.request.content.data);
          return local.clearLastNotificationResponseAsync();
        })
        .catch(() => undefined);
      return cleanup;
    } catch {
      update({
        ...EMPTY_PUSH_STATE,
        error: 'Push support is unavailable in this build. Install a new development build.',
      });
      cleanup();
      return cleanup;
    }
  },
  syncUser(userId: string | null) {
    const previous = activeUser;
    activeUser = userId;
    if (previous !== userId) {
      retryCount = 0;
      presented.clear();
      update({ registered: false, error: null });
    }
    clearTimeout(retryTimer);
    return enqueue(async () => {
      const runtime = DEMO ? null : messagingRuntime();
      if (!runtime) return;
      if ((await SecureStore.getItemAsync(CLEANUP_KEY)) === 'true') {
        try {
          await stopRegistration(runtime);
        } catch {
          update({
            registered: false,
            error: 'Device push cleanup is pending. Reconnect and reopen the app to retry.',
          });
          return;
        }
      }
      if (!userId) {
        update({ registered: false, error: null });
        if (previous) {
          await stopRegistration(runtime);
        }
        return;
      }
      try {
        if (!currentUser(userId)) return;
        const granted = await permission(runtime);
        update({ configured: true, permission: granted, registered: false });
        if ((await SecureStore.getItemAsync(REVOKE_KEY)) === 'true')
          await revokeRegistration(runtime);
        if (!currentUser(userId)) return;
        if (granted !== 'granted' || (await SecureStore.getItemAsync(OPT_IN_KEY)) !== 'true') {
          if ((await SecureStore.getItemAsync(BOUND_KEY)) === 'true')
            await revokeRegistration(runtime);
          return;
        }
        await channel();
        await register(runtime, userId);
        const dirty = await AsyncStorage.getItem('kheldim.push.inbox-dirty');
        if (dirty) await AsyncStorage.removeItem('kheldim.push.inbox-dirty');
      } catch {
        if (currentUser(userId)) {
          update({
            registered: false,
            error: 'Could not register push notifications. Check your connection and try again.',
          });
          retry(userId);
        }
      }
    }).catch(() => undefined);
  },
  enable(userId: string) {
    return enqueue(async () => {
      const runtime = DEMO ? null : messagingRuntime();
      if (!runtime || !currentUser(userId)) return;
      try {
        if ((await SecureStore.getItemAsync(CLEANUP_KEY)) === 'true')
          await stopRegistration(runtime);
        await channel();
        let granted: PushPermission;
        if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
          const result = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
          );
          granted = result === PermissionsAndroid.RESULTS.GRANTED ? 'granted' : 'denied';
        } else if (Platform.OS === 'ios') {
          const status = await runtime.api.requestPermission(runtime.messaging);
          granted =
            status === runtime.api.AuthorizationStatus.AUTHORIZED ||
            status === runtime.api.AuthorizationStatus.PROVISIONAL
              ? 'granted'
              : 'denied';
        } else granted = await permission(runtime);
        await SecureStore.setItemAsync(OPT_IN_KEY, String(granted === 'granted'));
        update({ permission: granted, registered: false, error: null });
        if (granted === 'granted') {
          if ((await SecureStore.getItemAsync(REVOKE_KEY)) === 'true')
            await revokeRegistration(runtime);
          await register(runtime, userId);
        }
      } catch {
        if (currentUser(userId)) {
          update({
            registered: false,
            error: 'Push setup did not finish. Check notification settings and try again.',
          });
          retry(userId);
        }
      }
    });
  },
  disable(userId: string) {
    return enqueue(async () => {
      const runtime = DEMO ? null : messagingRuntime();
      if (!runtime || !currentUser(userId)) return;
      await SecureStore.setItemAsync(OPT_IN_KEY, 'false');
      clearTimeout(retryTimer);
      try {
        await revokeRegistration(runtime);
        update({ error: null });
      } catch {
        update({
          error:
            'Push cleanup is pending. Reconnect to retry or sign out online to revoke this device.',
        });
        retry(userId);
      }
    });
  },
  async developmentToken() {
    if (!__DEV__ || !state.registered) return null;
    const runtime = messagingRuntime();
    return runtime ? runtime.api.getToken(runtime.messaging) : null;
  },
};
