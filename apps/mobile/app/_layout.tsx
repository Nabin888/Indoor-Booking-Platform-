import React, { useEffect } from 'react';
import { View, Platform, ActivityIndicator, AppState, type ViewStyle } from 'react-native';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Ionicons } from '@expo/vector-icons';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { colors } from '@kheldim/design-tokens';
import { useApp } from '../src/lib/state';
import { PushProvider } from '../src/notifications/PushProvider';
import { LiveAvailability } from '../src/lib/live';
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60000, retry: 1, refetchOnWindowFocus: true },
    mutations: { retry: false },
  },
});
export default function Layout() {
  const pathname = usePathname();
  // Preload the icon font: icons that load it lazily throw an uncaught error if loading times out.
  const [loaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_700Bold,
    ...Ionicons.font,
  });
  const ready = useApp((s) => s.ready);
  const hydrate = useApp((s) => s.hydrate);
  useEffect(() => {
    void hydrate();
  }, [hydrate]);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const listener = AppState.addEventListener('change', (state) =>
      focusManager.setFocused(state === 'active'),
    );
    return () => listener.remove();
  }, []);
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <LiveAvailability />
        <View
          style={[
            { flex: 1, backgroundColor: Platform.OS === 'web' ? '#E7EBEE' : colors.bg },
            Platform.OS === 'web' &&
              pathname.startsWith('/venue/') &&
              ({ height: '100dvh', maxHeight: '100dvh', minHeight: 0 } as unknown as ViewStyle),
          ]}
        >
          <View
            style={{
              flex: 1,
              width: '100%',
              maxWidth:
                Platform.OS === 'web'
                  ? pathname === '/'
                    ? 960
                    : pathname.startsWith('/owner')
                      ? 1440
                      : pathname.startsWith('/venue/')
                        ? 1120
                        : pathname.startsWith('/booking/') || pathname === '/booking-preview'
                          ? 760
                          : 390
                  : undefined,
              alignSelf: 'center',
              backgroundColor: colors.bg,
              overflow: 'hidden',
            }}
          >
            <StatusBar style="dark" />
            {(!loaded && !fontError) || !ready ? (
              <View style={{ flex: 1, justifyContent: 'center' }}>
                <ActivityIndicator color={colors.green} />
              </View>
            ) : (
              <PushProvider>
                <Stack
                  screenOptions={{
                    headerShown: false,
                    contentStyle: { backgroundColor: colors.bg },
                    animation: 'slide_from_right',
                  }}
                >
                  <Stack.Screen name="(tabs)" />
                  <Stack.Screen name="login" options={{ presentation: 'modal' }} />
                </Stack>
              </PushProvider>
            )}
          </View>
        </View>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
