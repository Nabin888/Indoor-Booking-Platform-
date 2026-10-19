import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors as c, playSpot as p } from '@kheldim/design-tokens';
import { Icon, Text } from './ui';

const seen = new Set<string>();
const accents = [
  { x: '15%', y: 24, angle: '-25deg', color: p.lime },
  { x: '27%', y: 4, angle: '30deg', color: c.ink },
  { x: '73%', y: 12, angle: '40deg', color: p.lime },
  { x: '83%', y: 48, angle: '-30deg', color: c.ink },
  { x: '8%', y: 76, angle: '65deg', color: p.lime },
  { x: '65%', y: 76, angle: '-45deg', color: p.lime },
] as const;
export function BookingCelebration({
  bookingId,
  animate = false,
}: {
  bookingId: string;
  animate?: boolean;
}) {
  const entrance = useRef(new Animated.Value(1)).current;
  const confetti = useRef(new Animated.Value(0)).current;
  const [burst, setBurst] = useState(false);
  useEffect(() => {
    let disposed = false;
    let reducedDuringSetup = false;
    let animation: Animated.CompositeAnimation | undefined;
    const stop = () => {
      animation?.stop();
      entrance.setValue(1);
      confetti.setValue(0);
      if (!disposed) setBurst(false);
    };
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (reduce) => {
      reducedDuringSetup = reduce;
      if (reduce) stop();
    });
    void (async () => {
      if (!animate || seen.has(bookingId)) return;
      const reduced = await AccessibilityInfo.isReduceMotionEnabled().catch(() => true);
      const key = `kheldim.confirmation.seen.${bookingId}`;
      const already = await AsyncStorage.getItem(key).catch(() => '1');
      if (disposed || seen.has(bookingId)) return;
      seen.add(bookingId);
      if (already) return;
      await AsyncStorage.setItem(key, '1').catch(() => undefined);
      if (disposed || reduced || reducedDuringSetup) return;
      entrance.setValue(0);
      confetti.setValue(0);
      setBurst(true);
      animation = Animated.parallel([
        Animated.timing(entrance, {
          toValue: 1,
          duration: 420,
          easing: Easing.out(Easing.back(1.4)),
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(confetti, {
          toValue: 1,
          duration: 1000,
          easing: Easing.out(Easing.quad),
          useNativeDriver: Platform.OS !== 'web',
        }),
      ]);
      animation.start(() => {
        if (!disposed) setBurst(false);
      });
    })();
    return () => {
      disposed = true;
      animation?.stop();
      subscription.remove();
    };
  }, [bookingId, animate, entrance, confetti]);
  return (
    <View style={styles.hero}>
      <View
        pointerEvents="none"
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.art}
      >
        <View style={styles.staticAccent} />
        <View style={styles.football}>
          <Icon name="football-outline" size={36} />
        </View>
        <Animated.View
          style={[
            styles.check,
            {
              opacity: entrance,
              transform: [
                { scale: entrance.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) },
              ],
            },
          ]}
        >
          <Icon name="checkmark" size={60} />
        </Animated.View>
        {burst && (
          <View testID="confirmation-burst" pointerEvents="none" style={StyleSheet.absoluteFill}>
            {accents.map((item, i) => (
              <Animated.View
                key={i}
                style={{
                  position: 'absolute',
                  left: item.x,
                  top: item.y,
                  width: 6,
                  height: 13,
                  borderRadius: 2,
                  backgroundColor: item.color,
                  opacity: confetti.interpolate({
                    inputRange: [0, 0.1, 0.6, 1],
                    outputRange: [0, 1, 1, 0],
                  }),
                  transform: [
                    {
                      translateY: confetti.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-8, 28 + i * 2],
                      }),
                    },
                    { rotate: item.angle },
                  ],
                }}
              />
            ))}
          </View>
        )}
      </View>
      <Text accessibilityRole="header" weight="bold" style={styles.title}>
        Your court is booked!
      </Text>
      <Text style={styles.support}>Game on. Get ready to play!</Text>
      <View style={styles.underline} />
    </View>
  );
}
const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingTop: 4, paddingBottom: 8, gap: 4 },
  art: {
    height: 112,
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: {
    width: 98,
    height: 98,
    borderRadius: 49,
    backgroundColor: p.lime,
    borderWidth: 6,
    borderColor: '#E4F79B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  football: { position: 'absolute', right: '10%', top: 39, transform: [{ rotate: '18deg' }] },
  staticAccent: {
    position: 'absolute',
    left: '12%',
    top: 42,
    width: 26,
    height: 5,
    borderRadius: 3,
    backgroundColor: p.lime,
    transform: [{ rotate: '-26deg' }],
  },
  title: { fontSize: 26, lineHeight: 34, letterSpacing: -0.9, textAlign: 'center' },
  support: { fontSize: 14, lineHeight: 21, color: '#596579', textAlign: 'center' },
  underline: {
    height: 3,
    width: 100,
    backgroundColor: p.lime,
    borderRadius: 3,
    marginTop: 3,
    transform: [{ rotate: '-3deg' }],
  },
});
