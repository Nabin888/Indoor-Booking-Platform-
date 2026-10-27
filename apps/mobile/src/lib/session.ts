import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { Session } from '@kheldim/domain';
let current: Session | null = null;
const listeners = new Set<() => void>();
export const sessionStorage = {
  get: () => current,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  async load() {
    if (Platform.OS !== 'web') {
      const raw = await SecureStore.getItemAsync('kheldim.session');
      if (raw) {
        try {
          current = JSON.parse(raw) as Session;
        } catch {
          await SecureStore.deleteItemAsync('kheldim.session');
        }
      }
    }
    return current;
  },
  async set(session: Session | null) {
    current = session;
    if (Platform.OS !== 'web') {
      if (session) await SecureStore.setItemAsync('kheldim.session', JSON.stringify(session));
      else await SecureStore.deleteItemAsync('kheldim.session');
    }
    for (const listener of listeners) listener();
  },
};
