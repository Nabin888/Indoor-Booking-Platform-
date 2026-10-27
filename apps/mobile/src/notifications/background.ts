import AsyncStorage from '@react-native-async-storage/async-storage';
import { messagingRuntime } from './firebase';

const runtime = messagingRuntime();
try {
  if (runtime) {
    runtime.api.setBackgroundMessageHandler(runtime.messaging, async () => {
      // FCM/APNs displays the remote notification. Never display a second local
      // alert, navigate, trust a payment claim, or persist message bodies here.
      await AsyncStorage.setItem('kheldim.push.inbox-dirty', '1').catch(() => undefined);
    });
  }
} catch {
  // An older custom build may lack the native handler. The settings screen
  // reports that push is unavailable; never prevent the application from opening.
}
