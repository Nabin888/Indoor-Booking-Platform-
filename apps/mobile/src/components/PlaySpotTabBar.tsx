import React from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { playSpotHome as p } from '@kheldim/design-tokens';
import { PlaySpotIcon } from './PlaySpotPrimitives';
import { Icon, Text } from './ui';
import type { PlaySpotAsset } from '../lib/playspot';

type BottomTabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];
const items: { route: string; label: string; icon: PlaySpotAsset }[] = [
  { route: 'index', label: 'Home', icon: 'home' },
  { route: 'bookings', label: 'My Bookings', icon: 'bookings' },
  { route: 'explore', label: 'Book Now', icon: 'book' },
  { route: 'chat', label: 'Chats', icon: 'chat' },
  { route: 'store', label: 'Stores', icon: 'store' },
];
export function PlaySpotTabBar({ state, navigation }: BottomTabBarProps) {
  const { bottom } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const labelSize = width < 380 ? 10 : 11;
  return (
    <View testID="playspot-navigation" style={[styles.bar, { paddingBottom: Math.max(bottom, 8) }]}>
      <View testID="navigation-surface" pointerEvents="none" style={styles.surface} />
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
            style={styles.tab}
          >
            <View
              testID={`tab-icon-${item.route}`}
              style={[styles.icon, item.route === 'explore' && styles.primaryIcon]}
            >
              {item.route === 'index' ? (
                <Svg width={26} height={26} viewBox="0 0 36 36">
                  <Path
                    d="M3 15L18 3L33 15V33H22.5V21H13.5V33H3V15Z"
                    fill={selected ? p.lime : 'none'}
                    stroke={p.ink}
                    strokeWidth={2.55}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
              ) : item.route === 'chat' ? (
                <Icon name="chatbubble-outline" size={26} color={p.ink} />
              ) : item.route === 'store' ? (
                <Icon name="cart-outline" size={25} color={p.ink} />
              ) : (
                <PlaySpotIcon
                  name={item.icon}
                  size={item.route === 'explore' ? 28 : 24}
                  scale={1}
                />
              )}
            </View>
            <Text
              weight={selected ? 'bold' : 'regular'}
              style={[styles.label, { fontSize: labelSize }, selected && { color: p.ink }]}
              numberOfLines={2}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: 'transparent',
    paddingHorizontal: 8,
  },
  surface: {
    position: 'absolute',
    top: 14,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: p.white,
    borderTopWidth: 1,
    borderTopColor: p.line,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  tab: {
    flex: 1,
    minWidth: 0,
    minHeight: 76,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 3,
  },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  primaryIcon: {
    position: 'absolute',
    top: 0,
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 4,
    borderColor: '#E6F8A8',
    backgroundColor: p.lime,
    shadowColor: '#526510',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  label: { lineHeight: 14, color: p.muted, textAlign: 'center' },
});
