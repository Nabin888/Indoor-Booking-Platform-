import React, { useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { Button, Card, Text, s } from '../components/ui';
import { useApp } from '../lib/state';
import { gateway } from '../lib/gateway';
import { pushClient } from './service';
import { usePushState } from './PushProvider';

export function PushControls() {
  const userId = useApp((state) => state.user?.id);
  const status = usePushState();
  const [token, setToken] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: async () => {
      setToken(null);
      setNotice(null);
      if (!userId) return;
      if (status.registered) await pushClient.disable(userId);
      else await pushClient.enable(userId);
    },
  });
  const test = useMutation({
    mutationFn: () => gateway.testPushNotification(),
    onSuccess: () => setNotice('Test queued. Check this device to verify delivery.'),
    onError: () =>
      setNotice('Test sending is unavailable. The server must enable development push testing.'),
  });
  return (
    <Card>
      <Text weight="bold">Device notifications</Text>
      <Text style={s.muted}>
        {Platform.OS === 'web'
          ? 'Open the Android or iOS app to enable device notifications.'
          : !status.configured
            ? 'Push support is not configured in this build. Your in-app inbox remains available.'
            : status.registered
              ? 'Booking and game updates are enabled on this device.'
              : status.permission === 'denied'
                ? 'Notification permission was denied. You can change it in device settings.'
                : 'Get booking, payment and team updates. Message text and entry credentials stay private.'}
      </Text>
      {status.configured && (
        <Button
          title={status.registered ? 'Disable push notifications' : 'Enable push notifications'}
          variant="outline"
          loading={change.isPending}
          onPress={() => change.mutate()}
        />
      )}
      {status.permission === 'denied' && (
        <Button
          title="Open device settings"
          variant="outline"
          onPress={() => {
            void Linking.openSettings().catch(() =>
              setNotice('Open notification settings on your device.'),
            );
          }}
        />
      )}
      {(status.error || change.error) && (
        <Text style={s.muted}>
          {status.error ?? 'Could not update device notifications. Try again.'}
        </Text>
      )}
      {__DEV__ && status.registered && (
        <View style={{ gap: 8 }}>
          <Button
            title="Show FCM test token"
            variant="outline"
            onPress={() => {
              void pushClient
                .developmentToken()
                .then(setToken)
                .catch(() => setNotice('Could not retrieve the device test token.'));
            }}
          />
          {token && (
            <>
              <Text style={s.muted}>
                Development only. Select and copy this into Firebase Console’s test-message dialog.
              </Text>
              <Text selectable style={{ fontSize: 12, lineHeight: 18 }}>
                {token}
              </Text>
            </>
          )}
          <Button
            title="Send test notification"
            variant="outline"
            loading={test.isPending}
            onPress={() => test.mutate()}
          />
        </View>
      )}
      {notice && <Text style={s.muted}>{notice}</Text>}
    </Card>
  );
}
