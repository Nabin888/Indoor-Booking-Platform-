import { isRunningInExpoGo } from 'expo';
import { nativeEsewa } from '../../modules/kheldim-esewa';

export function esewaCheckoutRequirement(): { title: string; message: string } | null {
  if (isRunningInExpoGo())
    return {
      title: 'Kheldim development build required',
      message:
        'Expo Go can preview the app, but it cannot open the native eSewa SDK. Install the Kheldim development app and connect it to the sandbox API to test checkout.',
    };
  try {
    nativeEsewa();
    return null;
  } catch {
    return {
      title: 'Rebuild the Kheldim app',
      message:
        'This app does not include the native eSewa SDK. Install a new Kheldim development build before testing checkout.',
    };
  }
}
