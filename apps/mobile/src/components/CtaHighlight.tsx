import React, { useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

// The web renderer has no native animation driver.
const useNativeDriver = Platform.OS !== 'web';
/** One heartbeat: breathe in and out, the shine crosses mid-breath, then the arrow nudges. */
const BEAT_MS = 2400;

/** Follows the system "Reduce motion" setting so attention effects never animate for those users. */
export function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => mounted && setReduce(value))
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
  return reduce;
}

/**
 * The shared beat (0 → 1, repeating) that keeps the glow, breathing, shine and arrow in sync.
 * Returns null when inactive or when the user prefers reduced motion, so the button stays still.
 */
export function useCtaBeat(active: boolean) {
  const reduceMotion = useReduceMotion();
  const animate = active && !reduceMotion;
  const beat = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!animate) {
      beat.setValue(0);
      return;
    }
    // A single linear timing per cycle; every effect shapes its own timing by interpolation.
    const loop = Animated.loop(
      Animated.timing(beat, {
        toValue: 1,
        duration: BEAT_MS,
        easing: Easing.linear,
        useNativeDriver,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [animate, beat]);
  return animate ? beat : null;
}

// A smooth breath: rest, swell to the peak at mid-beat, settle back.
const BREATH_IN = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 1];
const breath = (beat: Animated.Value, low: number, high: number) =>
  beat.interpolate({
    inputRange: BREATH_IN,
    outputRange: [
      low,
      low + (high - low) * 0.35,
      low + (high - low) * 0.85,
      high,
      high * 0.5 + low * 0.5,
      low,
      low,
    ],
  });

/** Breathes the wrapped button and lights a soft glow behind it on the same beat. */
export function CtaGlow({
  beat,
  color,
  radius,
  children,
}: PropsWithChildren<{ beat: Animated.Value | null; color: string; radius: number }>) {
  if (!beat) return <View>{children}</View>;
  return (
    <View>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: radius + 6,
            backgroundColor: color,
            opacity: breath(beat, 0.12, 0.55),
            transform: [{ scaleX: breath(beat, 1.0, 1.045) }, { scaleY: breath(beat, 1.06, 1.38) }],
          },
        ]}
      />
      <Animated.View style={{ transform: [{ scale: breath(beat, 1, 1.03) }] }}>
        {children}
      </Animated.View>
    </View>
  );
}

/**
 * A soft gloss that sweeps across the button while it breathes in. Place it first inside a
 * control with `overflow: 'hidden'` and a border radius, so it is clipped to the button.
 */
export function CtaShine({ beat }: { beat: Animated.Value | null }) {
  const [width, setWidth] = useState(0);
  if (!beat) return null;
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
    >
      {width > 0 && (
        <Animated.View
          style={[
            styles.shine,
            {
              transform: [
                {
                  translateX: beat.interpolate({
                    inputRange: [0, 0.12, 0.52, 1],
                    outputRange: [
                      -SHINE_WIDTH * 1.5,
                      -SHINE_WIDTH * 1.5,
                      width + SHINE_WIDTH / 2,
                      width + SHINE_WIDTH / 2,
                    ],
                  }),
                },
                { skewX: '-20deg' },
              ],
            },
          ]}
        >
          {/* Soft edges: transparent → bright → transparent, so it reads as gloss, not a stripe. */}
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id="kheldim-cta-shine" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
                <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.65" />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#kheldim-cta-shine)" />
          </Svg>
        </Animated.View>
      )}
    </View>
  );
}

/** Nudges the wrapped arrow forward twice after the shine passes: "tap here". */
export function CtaArrow({ beat, children }: PropsWithChildren<{ beat: Animated.Value | null }>) {
  if (!beat) return <>{children}</>;
  return (
    <Animated.View
      style={{
        transform: [
          {
            translateX: beat.interpolate({
              inputRange: [0, 0.55, 0.62, 0.69, 0.76, 0.83, 1],
              outputRange: [0, 0, 6, 0, 6, 0, 0],
            }),
          },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

const SHINE_WIDTH = 64;
const styles = StyleSheet.create({
  shine: { position: 'absolute', top: 0, bottom: 0, left: 0, width: SHINE_WIDTH },
});
