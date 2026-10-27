import Constants, { ExecutionEnvironment } from 'expo-constants';

export function messagingRuntime() {
  if (
    process.env.EXPO_PUBLIC_FCM_ENABLED !== 'true' ||
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient
  )
    return null;
  try {
    // Lazy native imports keep missing Firebase configuration and older development
    // clients safe. Web resolves the separate service/background implementations.
    const app =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@react-native-firebase/app') as typeof import('@react-native-firebase/app');
    const api =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@react-native-firebase/messaging') as typeof import('@react-native-firebase/messaging');
    if (!app.getApps().length) return null;
    return { api, messaging: api.getMessaging(app.getApp()) };
  } catch {
    return null;
  }
}
