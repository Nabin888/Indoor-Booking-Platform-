import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { router, useRootNavigationState } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '../lib/state';
import { sessionStorage } from '../lib/session';
import { pushClient } from './service';
import { EMPTY_PUSH_STATE, pushDestination, type PushData, type PushState } from './types';

const PushContext = createContext<PushState>(EMPTY_PUSH_STATE);
export const usePushState = () => useContext(PushContext);

export function PushProvider({ children }: React.PropsWithChildren) {
  const userId = useApp((s) => s.user?.id ?? null);
  const ready = useApp((s) => s.ready);
  const navigation = useRootNavigationState();
  const client = useQueryClient();
  const [status, setStatus] = useState(EMPTY_PUSH_STATE);
  const [pending, setPending] = useState<PushData | null>(null);
  const opened = useRef(new Set<string>());
  useEffect(
    () =>
      pushClient.observe(setStatus, setPending, () => {
        void client.invalidateQueries({ queryKey: ['notifications'] });
        void client.invalidateQueries({ queryKey: ['bookings'] });
        void client.invalidateQueries({ queryKey: ['teams'] });
        void client.invalidateQueries({ queryKey: ['messages'] });
      }),
    [client],
  );
  useEffect(() => {
    if (!ready) return;
    void pushClient.syncUser(userId);
    // Session refresh rotates sid even if the signed-in user's ID does not change.
    const unsubscribe = sessionStorage.subscribe(() => {
      void pushClient.syncUser(sessionStorage.get()?.user.id ?? null);
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void pushClient.syncUser(sessionStorage.get()?.user.id ?? null);
        void client.invalidateQueries({ queryKey: ['notifications'] });
      }
    });
    return () => {
      unsubscribe();
      appState.remove();
    };
  }, [ready, userId, client]);
  useEffect(() => {
    if (!pending || !ready || !navigation?.key) return;
    setPending(null);
    if (opened.current.has(pending.notificationId)) return;
    opened.current.add(pending.notificationId);
    if (opened.current.size > 100) opened.current.delete(opened.current.values().next().value!);
    if (!userId) {
      router.push('/account/notifications');
      return;
    }
    const destination = pushDestination(pending, userId);
    if (destination) router.push(destination);
  }, [pending, ready, navigation?.key, userId]);
  return <PushContext.Provider value={status}>{children}</PushContext.Provider>;
}
