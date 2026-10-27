import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const storage = new Map<string, string>();
  const listeners: {
    message?: (message: {
      data?: Record<string, string>;
      notification?: { title: string; body: string };
    }) => Promise<void>;
    token?: (token: string) => void;
    remoteOpen?: (message: { data: Record<string, string> }) => void;
    localOpen?: (response: {
      notification: { request: { content: { data: Record<string, string> } } };
    }) => void;
  } = {};
  return {
    storage,
    listeners,
    user: { id: 'user-a' } as { id: string } | null,
    available: true,
    os: { OS: 'android', Version: 34 },
    permissions: {
      PERMISSIONS: { POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS' },
      RESULTS: { GRANTED: 'granted', DENIED: 'denied', NEVER_ASK_AGAIN: 'never_ask_again' },
      check: vi.fn(),
      request: vi.fn(),
    },
    secure: { getItemAsync: vi.fn(), setItemAsync: vi.fn(), deleteItemAsync: vi.fn() },
    asyncStorage: { getItem: vi.fn(), removeItem: vi.fn(), setItem: vi.fn() },
    gateway: { registerPushDevice: vi.fn(), revokePushDevice: vi.fn() },
    api: {
      AuthorizationStatus: { AUTHORIZED: 1, PROVISIONAL: 2, NOT_DETERMINED: -1, DENIED: 0 },
      hasPermission: vi.fn(),
      requestPermission: vi.fn(),
      setAutoInitEnabled: vi.fn(),
      registerDeviceForRemoteMessages: vi.fn(),
      getAPNSToken: vi.fn(),
      getToken: vi.fn(),
      deleteToken: vi.fn(),
      onMessage: vi.fn(),
      onTokenRefresh: vi.fn(),
      onNotificationOpenedApp: vi.fn(),
      getInitialNotification: vi.fn(),
    },
    local: {
      AndroidImportance: { HIGH: 4 },
      AndroidNotificationVisibility: { PRIVATE: 0 },
      setNotificationChannelAsync: vi.fn(),
      getPermissionsAsync: vi.fn(),
      setNotificationHandler: vi.fn(),
      scheduleNotificationAsync: vi.fn(),
      addNotificationResponseReceivedListener: vi.fn(),
      getLastNotificationResponseAsync: vi.fn(),
      clearLastNotificationResponseAsync: vi.fn(),
      dismissAllNotificationsAsync: vi.fn(),
    },
    removeLocalListener: vi.fn(),
    unsubscribeMessage: vi.fn(),
    unsubscribeToken: vi.fn(),
    unsubscribeOpen: vi.fn(),
  };
});

vi.mock('react-native', () => ({ Platform: mocks.os, PermissionsAndroid: mocks.permissions }));
vi.mock('expo-secure-store', () => mocks.secure);
vi.mock('expo-crypto', () => ({
  getRandomBytesAsync: async () => new Uint8Array(32).fill(7),
  randomUUID: () => 'b582024e-e3f1-4ea0-9d7c-84ac6dfd5601',
}));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: mocks.asyncStorage }));
vi.mock('../lib/gateway', () => ({ gateway: mocks.gateway, DEMO: false }));
vi.mock('../lib/session', () => ({
  sessionStorage: { get: () => (mocks.user ? { user: mocks.user } : null) },
}));
vi.mock('./firebase', () => ({
  messagingRuntime: () =>
    mocks.available ? { messaging: 'native-messaging', api: mocks.api } : null,
}));
vi.mock('./local', () => ({ localNotifications: () => mocks.local }));

const OPT_IN = 'kheldim.push.enabled';
const INSTALLATION = 'kheldim.push.installation.v1';
const payload = {
  userId: 'user-a',
  type: 'chat_message',
  targetId: 'team-1',
  notificationId: 'event-1',
};
const cleanup: (() => void)[] = [];
async function flush() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}
async function client() {
  const { pushClient } = await import('./service');
  const onState = vi.fn();
  const onOpen = vi.fn();
  const onInbox = vi.fn();
  cleanup.push(pushClient.observe(onState, onOpen, onInbox));
  await flush();
  return { pushClient, onState, onOpen, onInbox };
}
function denyPermission() {
  mocks.permissions.check.mockResolvedValue(false);
  mocks.permissions.request.mockResolvedValue('denied');
  mocks.local.getPermissionsAsync.mockResolvedValue({
    granted: false,
    status: 'denied',
    canAskAgain: false,
  });
}

describe('native push lifecycle', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubGlobal('__DEV__', true);
    mocks.storage.clear();
    mocks.storage.set(OPT_IN, 'false');
    mocks.user = { id: 'user-a' };
    mocks.available = true;
    mocks.os.OS = 'android';
    mocks.os.Version = 34;
    delete mocks.listeners.message;
    delete mocks.listeners.token;
    delete mocks.listeners.remoteOpen;
    delete mocks.listeners.localOpen;
    mocks.secure.getItemAsync.mockImplementation(async (key) => mocks.storage.get(key) ?? null);
    mocks.secure.setItemAsync.mockImplementation(async (key, value) => {
      mocks.storage.set(key, value);
    });
    mocks.secure.deleteItemAsync.mockImplementation(async (key) => {
      mocks.storage.delete(key);
    });
    mocks.asyncStorage.getItem.mockResolvedValue(null);
    mocks.asyncStorage.removeItem.mockResolvedValue(undefined);
    mocks.permissions.check.mockResolvedValue(true);
    mocks.permissions.request.mockResolvedValue('granted');
    mocks.api.hasPermission.mockResolvedValue(1);
    mocks.api.requestPermission.mockResolvedValue(1);
    mocks.api.setAutoInitEnabled.mockResolvedValue(undefined);
    mocks.api.registerDeviceForRemoteMessages.mockResolvedValue(undefined);
    mocks.api.getAPNSToken.mockResolvedValue('apns-test-token');
    mocks.api.getToken.mockResolvedValue('fcm-test-token-12345678901234567890');
    mocks.api.deleteToken.mockResolvedValue(undefined);
    mocks.api.getInitialNotification.mockResolvedValue(null);
    mocks.api.onMessage.mockImplementation((_runtime, listener) => {
      mocks.listeners.message = listener;
      return mocks.unsubscribeMessage;
    });
    mocks.api.onTokenRefresh.mockImplementation((_runtime, listener) => {
      mocks.listeners.token = listener;
      return mocks.unsubscribeToken;
    });
    mocks.api.onNotificationOpenedApp.mockImplementation((_runtime, listener) => {
      mocks.listeners.remoteOpen = listener;
      return mocks.unsubscribeOpen;
    });
    mocks.local.getPermissionsAsync.mockResolvedValue({
      granted: true,
      status: 'granted',
      canAskAgain: true,
    });
    mocks.local.scheduleNotificationAsync.mockResolvedValue('scheduled');
    mocks.local.setNotificationHandler.mockImplementation(() => undefined);
    mocks.local.setNotificationChannelAsync.mockResolvedValue(undefined);
    mocks.local.getLastNotificationResponseAsync.mockResolvedValue(null);
    mocks.local.clearLastNotificationResponseAsync.mockResolvedValue(undefined);
    mocks.local.dismissAllNotificationsAsync.mockResolvedValue(undefined);
    mocks.local.addNotificationResponseReceivedListener.mockImplementation((listener) => {
      mocks.listeners.localOpen = listener;
      return { remove: mocks.removeLocalListener };
    });
    mocks.gateway.registerPushDevice.mockResolvedValue({ active: true });
    mocks.gateway.revokePushDevice.mockResolvedValue(null);
  });
  afterEach(() => {
    for (const stop of cleanup.splice(0)) stop();
    vi.unstubAllGlobals();
  });

  it('does not auto-prompt or register before explicit opt-in', async () => {
    const { pushClient } = await client();
    await pushClient.syncUser('user-a');
    expect(mocks.permissions.request).not.toHaveBeenCalled();
    expect(mocks.api.requestPermission).not.toHaveBeenCalled();
    expect(mocks.api.getToken).not.toHaveBeenCalled();
    expect(mocks.gateway.registerPushDevice).not.toHaveBeenCalled();
  });

  it('requests Android permission and registers an installation only after enabling', async () => {
    const { pushClient, onState } = await client();
    await pushClient.syncUser('user-a');
    await pushClient.enable('user-a');
    expect(mocks.permissions.request).toHaveBeenCalledWith('android.permission.POST_NOTIFICATIONS');
    expect(mocks.gateway.registerPushDevice).toHaveBeenCalledWith({
      installationId: expect.stringMatching(/^[a-f0-9-]{36}$/),
      installationSecret: expect.stringMatching(/^[a-f0-9]{64}$/),
      platform: 'android',
      token: 'fcm-test-token-12345678901234567890',
    });
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({ permission: 'granted', registered: true, error: null }),
    );
  });

  it('keeps denied permission visible and never retrieves or registers a token', async () => {
    denyPermission();
    const { pushClient, onState } = await client();
    await pushClient.syncUser('user-a');
    await pushClient.enable('user-a');
    await pushClient.syncUser('user-a');
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({ permission: 'denied', registered: false }),
    );
    expect(mocks.api.getToken).not.toHaveBeenCalled();
    expect(mocks.gateway.registerPushDevice).not.toHaveBeenCalled();
  });

  it('retrieves an iOS token only after authorization and APNs registration', async () => {
    mocks.os.OS = 'ios';
    const { pushClient } = await client();
    await pushClient.syncUser('user-a');
    await pushClient.enable('user-a');
    expect(mocks.api.requestPermission).toHaveBeenCalled();
    expect(mocks.api.registerDeviceForRemoteMessages).toHaveBeenCalled();
    expect(mocks.api.getAPNSToken).toHaveBeenCalled();
    expect(mocks.gateway.registerPushDevice).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'ios' }),
    );
  });

  it('does not register with APNs or FCM when iOS authorization is denied', async () => {
    mocks.os.OS = 'ios';
    mocks.api.hasPermission.mockResolvedValue(0);
    mocks.api.requestPermission.mockResolvedValue(0);
    const { pushClient, onState } = await client();
    await pushClient.syncUser('user-a');
    await pushClient.enable('user-a');
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({ permission: 'denied', registered: false }),
    );
    expect(mocks.api.registerDeviceForRemoteMessages).not.toHaveBeenCalled();
    expect(mocks.api.getToken).not.toHaveBeenCalled();
    expect(mocks.gateway.registerPushDevice).not.toHaveBeenCalled();
  });

  it('re-registers a refreshed FCM token for the current session', async () => {
    mocks.storage.set(OPT_IN, 'true');
    const { pushClient } = await client();
    await pushClient.syncUser('user-a');
    mocks.api.getToken.mockResolvedValue('fcm-refreshed-token-123456789012345');
    mocks.listeners.token?.('fcm-refreshed-token-123456789012345');
    await flush();
    expect(mocks.gateway.registerPushDevice).toHaveBeenLastCalledWith(
      expect.objectContaining({ token: 'fcm-refreshed-token-123456789012345' }),
    );
  });

  it('uses generic foreground content and deduplicates repeated or wrong-account events', async () => {
    mocks.storage.set(OPT_IN, 'true');
    const { pushClient, onInbox } = await client();
    await pushClient.syncUser('user-a');
    await mocks.listeners.message?.({
      data: payload,
      notification: { title: 'PRIVATE TITLE', body: 'PRIVATE CHAT CONTENT' },
    });
    await mocks.listeners.message?.({ data: payload });
    await mocks.listeners.message?.({
      data: { ...payload, userId: 'another-user', notificationId: 'another-event' },
    });
    expect(mocks.local.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    const content = mocks.local.scheduleNotificationAsync.mock.calls[0]![0].content;
    expect(content.title).toBe('New team message');
    expect(content.body).toBe('Open Kheldim to view this update.');
    expect(JSON.stringify(content)).not.toContain('PRIVATE');
    expect(onInbox).toHaveBeenCalled();
    const handler = mocks.local.setNotificationHandler.mock.calls[0]![0];
    expect(
      await handler.handleNotification({ request: { content: { data: payload } } }),
    ).toMatchObject({ shouldShowBanner: false, shouldShowList: false });
    expect(
      await handler.handleNotification({ request: { content: { data: { kheldimLocal: '1' } } } }),
    ).toMatchObject({ shouldShowBanner: true, shouldShowList: true });
  });

  it('does not show an old account alert if the user changes during an async foreground read', async () => {
    mocks.storage.set(OPT_IN, 'true');
    const { pushClient } = await client();
    await pushClient.syncUser('user-a');
    let finishOptIn!: (value: string) => void;
    mocks.secure.getItemAsync.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          finishOptIn = resolve;
        }),
    );
    const handling = mocks.listeners.message?.({ data: payload });
    await flush();
    mocks.user = { id: 'user-b' };
    finishOptIn('true');
    await handling;
    expect(mocks.local.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('cleans up its FCM token and local notifications on logout', async () => {
    mocks.storage.set(OPT_IN, 'true');
    const { pushClient, onState } = await client();
    await pushClient.syncUser('user-a');
    mocks.user = null;
    await pushClient.syncUser(null);
    expect(mocks.api.setAutoInitEnabled).toHaveBeenLastCalledWith('native-messaging', false);
    expect(mocks.api.deleteToken).toHaveBeenCalledWith('native-messaging');
    expect(mocks.local.dismissAllNotificationsAsync).toHaveBeenCalled();
    expect(onState).toHaveBeenLastCalledWith(expect.objectContaining({ registered: false }));
  });

  it('revokes an existing registration when OS permission is removed', async () => {
    mocks.storage.set(OPT_IN, 'true');
    const { pushClient, onState } = await client();
    await pushClient.syncUser('user-a');
    denyPermission();
    await pushClient.syncUser('user-a');
    expect(mocks.gateway.revokePushDevice).toHaveBeenCalled();
    expect(mocks.api.deleteToken).toHaveBeenCalledWith('native-messaging');
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({ permission: 'denied', registered: false }),
    );
  });

  it('retries failed SDK cleanup after logout even without a signed-in account', async () => {
    mocks.storage.set(OPT_IN, 'true');
    const { pushClient } = await client();
    await pushClient.syncUser('user-a');
    mocks.api.deleteToken.mockRejectedValueOnce(new Error('offline'));
    mocks.user = null;
    await pushClient.syncUser(null);
    expect(mocks.storage.get('kheldim.push.cleanup-pending')).toBe('true');
    await pushClient.syncUser(null);
    expect(mocks.storage.has('kheldim.push.cleanup-pending')).toBe(false);
    expect(mocks.api.deleteToken).toHaveBeenCalledTimes(2);
    expect(mocks.gateway.registerPushDevice).toHaveBeenCalledTimes(1);
  });

  it('keeps offline opt-out pending and retries revocation without registering again', async () => {
    mocks.storage.set(OPT_IN, 'true');
    const { pushClient, onState } = await client();
    await pushClient.syncUser('user-a');
    mocks.gateway.revokePushDevice.mockRejectedValueOnce(
      new Error('Offline private server detail'),
    );
    await pushClient.disable('user-a');
    expect(mocks.storage.get(OPT_IN)).toBe('false');
    expect(mocks.storage.get('kheldim.push.revoke-pending')).toBe('true');
    expect(mocks.api.deleteToken).toHaveBeenCalledTimes(1);
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({ registered: false, error: expect.stringContaining('pending') }),
    );
    await pushClient.syncUser('user-a');
    expect(mocks.gateway.revokePushDevice).toHaveBeenCalledTimes(2);
    expect(mocks.storage.has('kheldim.push.revoke-pending')).toBe(false);
    expect(mocks.storage.has('kheldim.push.bound')).toBe(false);
    expect(mocks.gateway.registerPushDevice).toHaveBeenCalledTimes(1);
    expect(mocks.api.deleteToken).toHaveBeenCalledTimes(2);
  });

  it('does not finish stale registration after another account signs in', async () => {
    mocks.storage.set(OPT_IN, 'true');
    let finishToken!: (value: string) => void;
    mocks.api.getToken.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          finishToken = resolve;
        }),
    );
    const { pushClient } = await client();
    const first = pushClient.syncUser('user-a');
    await flush();
    expect(mocks.api.getToken).toHaveBeenCalledTimes(1);
    mocks.user = { id: 'user-b' };
    const next = pushClient.syncUser('user-b');
    finishToken('old-account-token');
    await Promise.all([first, next]);
    expect(mocks.gateway.registerPushDevice).toHaveBeenCalledTimes(1);
    expect(mocks.gateway.registerPushDevice).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'fcm-test-token-12345678901234567890' }),
    );
  });

  it('replaces corrupt installation storage instead of retrying an unusable identity forever', async () => {
    mocks.storage.set(OPT_IN, 'true');
    mocks.storage.set(INSTALLATION, '{corrupt-json');
    const { pushClient } = await client();
    await pushClient.syncUser('user-a');
    expect(mocks.gateway.registerPushDevice).toHaveBeenCalledWith(
      expect.objectContaining({ installationId: 'b582024e-e3f1-4ea0-9d7c-84ac6dfd5601' }),
    );
    expect(() => JSON.parse(mocks.storage.get(INSTALLATION)!)).not.toThrow();
  });

  it('reports safe errors without including token or server error details', async () => {
    mocks.gateway.registerPushDevice.mockRejectedValue(
      new Error('PRIVATE-KEY TOKEN secret-server-response'),
    );
    const { pushClient, onState } = await client();
    await pushClient.syncUser('user-a');
    await pushClient.enable('user-a');
    const latest = onState.mock.lastCall![0];
    expect(latest.registered).toBe(false);
    expect(latest.error).toBeTruthy();
    expect(latest.error).not.toMatch(/PRIVATE|TOKEN|secret-server-response/);
  });

  it('falls back safely when Firebase native messaging is not present', async () => {
    mocks.available = false;
    const { pushClient, onState } = await client();
    await pushClient.syncUser('user-a');
    await pushClient.enable('user-a');
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({ configured: false, registered: false }),
    );
    expect(mocks.api.getToken).not.toHaveBeenCalled();
    expect(mocks.gateway.registerPushDevice).not.toHaveBeenCalled();
  });

  it('forwards valid background remote and local taps while rejecting malformed destinations', async () => {
    const { onOpen } = await client();
    mocks.listeners.remoteOpen?.({ data: payload });
    mocks.listeners.localOpen?.({ notification: { request: { content: { data: payload } } } });
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onOpen).toHaveBeenLastCalledWith(payload);
    mocks.listeners.remoteOpen?.({ data: { ...payload, targetId: '../../payment' } });
    mocks.listeners.localOpen?.({
      notification: { request: { content: { data: { invalid: 'payload' } } } },
    });
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('reads valid terminated-app responses from both notification libraries', async () => {
    mocks.api.getInitialNotification.mockResolvedValue({ data: payload });
    mocks.local.getLastNotificationResponseAsync.mockResolvedValue({
      notification: {
        request: { content: { data: { ...payload, notificationId: 'local-event' } } },
      },
    });
    const { onOpen } = await client();
    expect(onOpen).toHaveBeenCalledWith(payload);
    expect(onOpen).toHaveBeenCalledWith({ ...payload, notificationId: 'local-event' });
    expect(mocks.local.clearLastNotificationResponseAsync).toHaveBeenCalledTimes(1);
  });

  it('ignores a late initial-notification promise after observer cleanup', async () => {
    let finishInitial!: (value: { data: typeof payload }) => void;
    mocks.api.getInitialNotification.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishInitial = resolve;
        }),
    );
    const { onOpen } = await client();
    cleanup.pop()!();
    finishInitial({ data: payload });
    await flush();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('does not crash the app when the local notification native module is unavailable', async () => {
    mocks.local.setNotificationHandler.mockImplementationOnce(() => {
      throw new Error('Unavailable native module detail');
    });
    const { onState } = await client();
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({ configured: false, registered: false, error: expect.any(String) }),
    );
    expect(mocks.api.onMessage).not.toHaveBeenCalled();
  });

  it('releases all installed observers once if a later native listener cannot initialize', async () => {
    mocks.local.addNotificationResponseReceivedListener.mockImplementationOnce(() => {
      throw new Error('Native module is absent');
    });
    const { onState } = await client();
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({ configured: false, registered: false }),
    );
    cleanup.pop()!();
    expect(mocks.unsubscribeMessage).toHaveBeenCalledTimes(1);
    expect(mocks.unsubscribeToken).toHaveBeenCalledTimes(1);
    expect(mocks.unsubscribeOpen).toHaveBeenCalledTimes(1);
  });
});
