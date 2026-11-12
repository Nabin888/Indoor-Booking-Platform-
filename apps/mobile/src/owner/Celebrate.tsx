import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import type { BookingDetail } from '@kheldim/domain';
import { Text } from '../components/ui';
import { dateOf, money, timeRange } from './api';
import { Action, k } from './kit';

const COLORS = ['#C9F04C', '#16A34A', '#0B5D33', '#FACC15', '#38BDF8', '#FFFFFF'];

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
  }, []);
  return reduced;
}

/** A one-shot shower of confetti from the top of the screen. */
function Confetti() {
  const { width, height } = useWindowDimensions();
  const pieces = useRef(
    Array.from({ length: 42 }, (_, i) => ({
      x: Math.random(),
      drift: (Math.random() - 0.5) * 120,
      delay: Math.random() * 300,
      size: 7 + Math.random() * 7,
      color: COLORS[i % COLORS.length]!,
      spin: 360 + Math.random() * 720,
      fall: new Animated.Value(0),
    })),
  ).current;
  useEffect(() => {
    Animated.parallel(
      pieces.map((p) =>
        Animated.timing(p.fall, {
          toValue: 1,
          duration: 1800 + Math.random() * 900,
          delay: p.delay,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ),
    ).start();
  }, [pieces]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {pieces.map((p, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            left: p.x * width,
            top: -20,
            width: p.size,
            height: p.size * 0.5,
            borderRadius: i % 4 === 0 ? p.size : 2,
            backgroundColor: p.color,
            opacity: p.fall.interpolate({ inputRange: [0, 0.8, 1], outputRange: [1, 1, 0] }),
            transform: [
              {
                translateY: p.fall.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, height * 0.85],
                }),
              },
              { translateX: p.fall.interpolate({ inputRange: [0, 1], outputRange: [0, p.drift] }) },
              {
                rotate: p.fall.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0deg', `${p.spin}deg`],
                }),
              },
            ],
          }}
        />
      ))}
    </View>
  );
}

/** Counts up to `to` (paisa) so the money lands with a little drama. */
function CountUp({ to, color }: { to: number; color?: string }) {
  const reduced = useReducedMotion();
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (reduced) return setValue(to);
    const anim = new Animated.Value(0);
    const id = anim.addListener(({ value: v }) => setValue(Math.round(v)));
    Animated.timing(anim, {
      toValue: to,
      duration: 900,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
    return () => anim.removeListener(id);
  }, [to, reduced]);
  return (
    <Text weight="bold" style={{ fontSize: 18, lineHeight: 24, color: color ?? k.ink }}>
      {money(value)}
    </Text>
  );
}

/** The moment after a counter booking: confetti, a stamped ticket and the next actions. */
export function BookedCelebration({
  booking,
  onShare,
  onView,
  onNew,
}: {
  booking: BookingDetail;
  onShare: () => void;
  onView: () => void;
  onNew: () => void;
}) {
  const reduced = useReducedMotion();
  const pop = useRef(new Animated.Value(0)).current;
  const stamp = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) {
      pop.setValue(1);
      stamp.setValue(1);
      return;
    }
    Animated.sequence([
      Animated.spring(pop, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }),
      Animated.spring(stamp, { toValue: 1, friction: 5, tension: 140, useNativeDriver: true }),
    ]).start();
    AccessibilityInfo.announceForAccessibility(`Court booked for ${booking.customerName}`);
  }, [pop, stamp, reduced, booking.customerName]);
  const hours = booking.hours.length || 1;
  const paid = booking.outstanding === 0;
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={st.page}>
        <Animated.View
          style={[
            st.badge,
            {
              transform: [
                { scale: pop },
                {
                  rotate: pop.interpolate({ inputRange: [0, 1], outputRange: ['-30deg', '0deg'] }),
                },
              ],
            },
          ]}
        >
          <Text weight="bold" style={{ fontSize: 40, lineHeight: 46, color: k.green }}>
            ✓
          </Text>
        </Animated.View>
        <Text weight="bold" style={st.kicker}>
          COURT BOOKED
        </Text>
        <Text weight="bold" style={st.title}>
          Game on, {booking.customerName.split(' ')[0]}!
        </Text>
        <View style={st.ticket}>
          <Text style={st.label}>COURT</Text>
          <Text weight="bold" style={{ color: '#fff', fontSize: 22, lineHeight: 28 }}>
            {booking.courtName}
          </Text>
          <Text weight="bold" style={{ color: k.lime, marginTop: 2 }}>
            {dateOf(booking.startsAt)} · {timeRange(booking.startsAt, booking.endsAt)} · {hours}{' '}
            hour{hours === 1 ? '' : 's'}
          </Text>
          <View style={st.tear} />
          <View
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <View style={{ flexShrink: 1 }}>
              <Text style={st.label}>PLAYER · CODE</Text>
              <Text style={{ color: '#DFE6E3' }}>{booking.customerName}</Text>
              <Text weight="bold" style={{ color: '#fff', letterSpacing: 1 }}>
                {booking.code}
              </Text>
            </View>
            <Animated.View
              style={[
                st.stamp,
                { borderColor: paid ? k.lime : '#FCA5A5' },
                {
                  opacity: stamp,
                  transform: [
                    { rotate: '-8deg' },
                    { scale: stamp.interpolate({ inputRange: [0, 1], outputRange: [2.4, 1] }) },
                  ],
                },
              ]}
            >
              <Text weight="bold" style={{ color: paid ? k.lime : '#FCA5A5', letterSpacing: 1 }}>
                {paid ? 'PAID' : 'BALANCE DUE'}
              </Text>
            </Animated.View>
          </View>
        </View>
        <View style={st.money}>
          <View style={st.cell}>
            <Text style={st.cellLabel}>Total</Text>
            <CountUp to={booking.total} />
          </View>
          <View style={st.cell}>
            <Text style={st.cellLabel}>Received</Text>
            <CountUp to={booking.paid} color={k.ok} />
          </View>
          <View style={st.cell}>
            <Text style={st.cellLabel}>Balance</Text>
            <CountUp to={booking.outstanding} color={booking.outstanding ? k.danger : k.ink} />
          </View>
        </View>
        <View style={{ width: '100%', gap: 10 }}>
          <Action title="Share receipt" icon="share-outline" onPress={onShare} />
          <Action title="View booking" variant="outline" onPress={onView} />
          <Action title="Next booking" variant="lime" icon="add" onPress={onNew} />
        </View>
      </ScrollView>
      {!reduced && <Confetti />}
    </View>
  );
}

const st = StyleSheet.create({
  page: { padding: 16, paddingBottom: 40, alignItems: 'center', gap: 12 },
  badge: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: k.lime,
    borderWidth: 4,
    borderColor: k.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  kicker: { fontSize: 12, letterSpacing: 2.4, color: k.ok },
  title: { fontSize: 28, lineHeight: 34, letterSpacing: -0.8, textAlign: 'center' },
  ticket: { width: '100%', backgroundColor: k.rail, borderRadius: 18, padding: 18, gap: 2 },
  label: { fontSize: 11, letterSpacing: 1.4, color: '#8D9A96' },
  tear: {
    borderTopWidth: 2,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.25)',
    marginVertical: 14,
  },
  stamp: { borderWidth: 2, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  money: { flexDirection: 'row', gap: 8, width: '100%' },
  cell: {
    flex: 1,
    backgroundColor: k.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: k.border,
    padding: 10,
  },
  cellLabel: { fontSize: 12, color: k.muted },
});
