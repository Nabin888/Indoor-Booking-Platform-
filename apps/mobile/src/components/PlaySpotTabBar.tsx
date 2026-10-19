import React from 'react';
import { Pressable, View } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { playSpot as p } from '@kheldim/design-tokens';
import { PlaySpotIcon, PlaySpotText, usePlaySpotScale } from './PlaySpotPrimitives';
import type { PlaySpotAsset } from '../lib/playspot';
type BottomTabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];
const items: { route: string; label: string; icon: PlaySpotAsset }[] = [
  { route: 'index', label: 'Home', icon: 'home' },
  { route: 'bookings', label: 'My Bookings', icon: 'bookings' },
  { route: 'explore', label: 'Book Now', icon: 'book' },
  { route: 'chat', label: 'Chat', icon: 'chat' },
  { route: 'store', label: 'Stores', icon: 'store' },
];
export function PlaySpotTabBar({ state, navigation }: BottomTabBarProps) {
  const scale = usePlaySpotScale();
  const { bottom } = useSafeAreaInsets();
  const u = (n: number) => n * scale;
  return (
    <View
      testID="playspot-navigation"
      style={{
        height: u(117) + bottom,
        backgroundColor: p.white,
        paddingHorizontal: u(36),
        paddingBottom: u(16) + bottom,
      }}
    >
      <View
        style={{
          flex: 1,
          flexDirection: 'row',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
        }}
      >
        {items.map((item) => {
          const route = state.routes.find((r) => r.name === item.route);
          if (!route) return null;
          const selected = state.routes[state.index]?.key === route.key;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityLabel={item.label}
              accessibilityState={{ selected }}
              hitSlop={4}
              onPress={() => {
                const event = navigation.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!event.defaultPrevented && !selected)
                  navigation.navigate(route.name, route.params);
              }}
              onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
              style={{ width: u(145), gap: u(8), alignItems: 'center' }}
            >
              {item.route === 'explore' ? (
                <View
                  style={{
                    width: u(70),
                    height: u(70),
                    borderRadius: u(100),
                    backgroundColor: p.lime,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <PlaySpotIcon name={item.icon} size={38} scale={scale} />
                </View>
              ) : (
                <PlaySpotIcon name={item.icon} size={36} scale={scale} />
              )}
              <PlaySpotText scale={scale} size={18} weight={selected ? 'bold' : 'regular'}>
                {item.label}
              </PlaySpotText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
