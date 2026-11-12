import React, { useState, type PropsWithChildren, type ReactNode } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { BookingRow } from '@kheldim/domain';
import { fontScaling, Icon, Text } from '../components/ui';
import {
  CHANNEL,
  dayShort,
  money,
  shiftDay,
  timeRange,
  today,
  when,
  type Role,
  type Workspace,
} from './api';

/** Owner POS palette (same as the web POS). */
export const k = {
  bg: '#F3F5F4',
  surface: '#FFFFFF',
  surface2: '#F6F8F7',
  border: '#E5EBE8',
  ink: '#0F1A17',
  ink2: '#3F4B47',
  muted: '#6B7773',
  rail: '#121A1C',
  lime: '#C9F04C',
  limeInk: '#11210F',
  green: '#0B5D33',
  line: '#16A34A',
  ok: '#15803D',
  okBg: '#E4F6EA',
  warn: '#B45309',
  warnBg: '#FFF4DC',
  info: '#1D4ED8',
  infoBg: '#E8EFFF',
  danger: '#C2281F',
  dangerBg: '#FDECEA',
  tileGreen: '#E4F6EA',
  tileAmber: '#FFF3DD',
  tileBlue: '#E7F0FF',
  tileRed: '#FDE9E7',
  tileViolet: '#EFEAFF',
  tileTeal: '#E2F5F1',
};

export function Box({
  children,
  style,
  title,
  right,
}: PropsWithChildren<{ style?: StyleProp<ViewStyle>; title?: string; right?: ReactNode }>) {
  return (
    <View style={[st.box, style]}>
      {(title || right) && (
        <View style={st.boxHead}>
          {title ? (
            <Text weight="bold" style={st.boxTitle}>
              {title}
            </Text>
          ) : (
            <View />
          )}
          {right}
        </View>
      )}
      {children}
    </View>
  );
}
export function Tile({
  icon,
  bg,
  color,
  size = 44,
}: {
  icon: string;
  bg: string;
  color: string;
  size?: number;
}) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 4,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name={icon} size={size * 0.5} color={color} />
    </View>
  );
}
const PILL: Record<string, [string, string, string]> = {
  PAID: ['Paid', k.okBg, k.ok],
  PARTIAL: ['Partial', k.warnBg, k.warn],
  UNPAID: ['Unpaid', k.dangerBg, k.danger],
  AWAITING: ['Online pending', k.infoBg, k.info],
  UPCOMING: ['Upcoming', k.infoBg, k.info],
  IN_PLAY: ['In play', k.okBg, k.ok],
  CHECKED_IN: ['Checked in', k.okBg, k.ok],
  COMPLETED: ['Completed', '#EEF1F0', k.ink2],
  AWAITING_PAYMENT: ['Awaiting payment', k.warnBg, k.warn],
  CANCELLED: ['Cancelled', k.dangerBg, k.danger],
  AVAILABLE: ['Available', '#E2F5EA', k.ok],
};
export function Pill({ value, label }: { value: string; label?: string }) {
  const [text, bg, color] = PILL[value] ?? [value, '#EEF1F0', k.ink2];
  return (
    <View style={[st.pill, { backgroundColor: bg }]}>
      <Text weight="bold" style={{ fontSize: 12, lineHeight: 16, color }}>
        {label ?? text}
      </Text>
    </View>
  );
}
export function Segment<T extends string>({
  value,
  onChange,
  items,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: string }[];
}) {
  return (
    <View style={st.segment} accessibilityRole="tablist">
      {items.map((i) => {
        const on = i.value === value;
        return (
          <Pressable
            key={i.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(i.value)}
            style={[st.segmentItem, on && st.segmentOn]}
          >
            <Text
              weight={on ? 'bold' : 'medium'}
              style={{ fontSize: 13, lineHeight: 18, color: on ? k.limeInk : k.ink2 }}
            >
              {i.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
export function Chips<T extends string>({
  value,
  onChange,
  items,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: string }[];
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8 }}
    >
      {items.map((i) => {
        const on = i.value === value;
        return (
          <Pressable
            key={i.value}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(i.value)}
            style={[st.chip, on && { backgroundColor: k.green, borderColor: k.green }]}
          >
            <Text
              weight="bold"
              style={{ fontSize: 13, lineHeight: 18, color: on ? '#fff' : k.ink }}
            >
              {i.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
export function Field({
  label,
  hint,
  ...props
}: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text weight="bold" style={{ fontSize: 13, lineHeight: 18 }}>
        {label}
      </Text>
      <TextInput
        {...fontScaling}
        placeholderTextColor={k.muted}
        accessibilityLabel={label}
        accessibilityHint={hint}
        {...props}
        style={[st.input, props.style]}
      />
      {hint && <Text style={{ fontSize: 12, lineHeight: 16, color: k.muted }}>{hint}</Text>}
    </View>
  );
}
export function Action({
  title,
  onPress,
  variant = 'green',
  icon,
  disabled,
  busy,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: 'green' | 'outline' | 'danger' | 'lime';
  icon?: string;
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg =
    variant === 'green'
      ? k.green
      : variant === 'danger'
        ? k.danger
        : variant === 'lime'
          ? k.lime
          : k.surface;
  const fg = variant === 'outline' ? k.green : variant === 'lime' ? k.limeInk : '#fff';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        st.action,
        {
          backgroundColor: bg,
          borderColor: variant === 'outline' ? k.green : bg,
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      {icon && <Icon name={icon} size={18} color={fg} />}
      <Text weight="bold" style={{ color: fg, fontSize: 15, lineHeight: 20 }}>
        {busy ? 'Working…' : title}
      </Text>
    </Pressable>
  );
}
export function Empty({ title, body }: { title: string; body?: string }) {
  return (
    <View style={{ padding: 24, alignItems: 'center', gap: 4 }}>
      <Text weight="bold" style={{ textAlign: 'center' }}>
        {title}
      </Text>
      {body && <Text style={{ color: k.muted, textAlign: 'center', fontSize: 13 }}>{body}</Text>}
    </View>
  );
}
export function Sheet({
  visible,
  title,
  onClose,
  children,
}: PropsWithChildren<{ visible: boolean; title: string; onClose: () => void }>) {
  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <View style={st.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={{ flex: 1 }}
          onPress={onClose}
        />
        <SafeAreaView edges={['bottom']} style={st.sheet}>
          <View style={st.handle} />
          <View style={[st.boxHead, { paddingHorizontal: 20 }]}>
            <Text weight="bold" style={{ fontSize: 18, lineHeight: 24 }}>
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={10}
              onPress={onClose}
            >
              <Icon name="close" size={22} color={k.ink} />
            </Pressable>
          </View>
          <ScrollView
            contentContainerStyle={{ padding: 20, gap: 14 }}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
export const channelIcon = (c: string) =>
  c === 'PHONE' ? 'call-outline' : c === 'WALK_IN' ? 'walk-outline' : 'phone-portrait-outline';

/** "All sports / Futsal / Basketball …" chips, shown only when the venue has 2+ sports. */
export function useSportFilter<T extends { sportId: string; sport: string }>(courts?: T[]) {
  const [sport, setSport] = useState('');
  const list = courts ?? [];
  const sports = [...new Map(list.map((c) => [c.sportId, c.sport])).entries()];
  const active = sports.some(([id]) => id === sport) ? sport : '';
  const shown = active ? list.filter((c) => c.sportId === active) : list;
  const chips =
    sports.length > 1 ? (
      <Chips
        value={active}
        onChange={setSport}
        items={[
          { value: '', label: 'All sports' },
          ...sports.map(([value, label]) => ({ value, label })),
        ]}
      />
    ) : null;
  return { shown, chips };
}

/** What every owner screen gets from the shell: the open venue, the role check and the booking sheet. */
export type OwnerCtx = {
  venue: Workspace;
  can: (min: Role) => boolean;
  openBooking: (id: string) => void;
  toast: (m: string) => void;
};

export function DateStep({
  date,
  onChange,
  min,
}: {
  date: string;
  onChange: (d: string) => void;
  min?: string;
}) {
  const atMin = !!min && date <= min;
  return (
    <View style={st.dateStep}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Previous day"
        hitSlop={8}
        disabled={atMin}
        onPress={() => onChange(shiftDay(date, -1))}
        style={{ opacity: atMin ? 0.3 : 1 }}
      >
        <Icon name="chevron-back" size={20} color={k.ink} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go to today"
        onPress={() => onChange(today())}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
      >
        <Icon name="calendar-outline" size={17} color={k.ink} />
        <Text weight="bold" style={{ fontSize: 14 }}>
          {date === today() ? `Today · ${dayShort(date)}` : dayShort(date)}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Next day"
        hitSlop={8}
        onPress={() => onChange(shiftDay(date, 1))}
      >
        <Icon name="chevron-forward" size={20} color={k.ink} />
      </Pressable>
    </View>
  );
}

export function BookingItem({
  b,
  onPress,
  showDate,
}: {
  b: BookingRow;
  onPress: () => void;
  showDate?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${b.customerName}, ${b.courtName}, ${timeRange(b.startsAt, b.endsAt)}`}
      onPress={onPress}
      style={st.item}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text weight="bold">{b.customerName}</Text>
        <Text style={{ fontSize: 13, color: k.ink2 }}>
          {b.courtName} · {showDate ? when(b.startsAt) : timeRange(b.startsAt, b.endsAt)}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
          <Icon name={channelIcon(b.channel)} size={15} color={k.ink2} />
          <Text style={{ fontSize: 12, color: k.ink2 }}>{CHANNEL[b.channel]}</Text>
          {b.outstanding > 0 && (
            <Text weight="bold" style={{ fontSize: 12, color: k.danger }}>
              · {money(b.outstanding)} due
            </Text>
          )}
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <Pill value={b.paymentState} />
        <Pill value={b.state} />
      </View>
    </Pressable>
  );
}

export const st = StyleSheet.create({
  box: {
    backgroundColor: k.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: k.border,
    padding: 16,
  },
  boxHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  boxTitle: { fontSize: 17, lineHeight: 22 },
  pill: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' },
  segment: {
    flexDirection: 'row',
    backgroundColor: k.surface2,
    borderWidth: 1,
    borderColor: k.border,
    borderRadius: 10,
    padding: 3,
    gap: 2,
    alignSelf: 'flex-start',
  },
  segmentItem: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  segmentOn: { backgroundColor: '#E9F8C9' },
  chip: {
    borderWidth: 1,
    borderColor: k.border,
    backgroundColor: k.surface,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  input: {
    height: 46,
    borderWidth: 1,
    borderColor: '#CFD8D4',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
    color: k.ink,
    backgroundColor: k.surface,
    fontFamily: 'Inter_400Regular',
  },
  action: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  backdrop: { flex: 1, backgroundColor: '#0A120F80', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: k.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '88%',
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: k.border,
    marginTop: 10,
    marginBottom: 6,
  },
  dateStep: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: k.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: k.border,
    paddingHorizontal: 12,
    minHeight: 48,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: k.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: k.border,
    padding: 12,
    marginBottom: 8,
  },
});
