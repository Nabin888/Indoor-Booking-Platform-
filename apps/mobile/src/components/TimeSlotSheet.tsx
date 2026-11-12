import React from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { money } from '@kheldim/domain';
import { colors as c, playSpotHome as p } from '@kheldim/design-tokens';
import { Icon, Text } from './ui';
import { slotRange } from '../lib/court-prototype';
import type { QuickCourt, QuickSlot } from '../lib/quick-book';

const statusText = { booked: 'Booked', elapsed: 'Over' } as const;

/**
 * Quick Book's time picker: every hour with its status, several hours selectable at once, and a
 * compact court switch beside the title.
 */
export function TimeSlotSheet({
  visible,
  dateLabel,
  courts,
  courtId,
  onCourt,
  slots,
  loading,
  hours,
  onToggle,
  onClear,
  onClose,
}: {
  visible: boolean;
  dateLabel: string;
  courts: QuickCourt[];
  courtId: string;
  onCourt: (id: string) => void;
  slots: QuickSlot[];
  loading: boolean;
  hours: number[];
  onToggle: (hour: number) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const total = slots
    .filter((slot) => hours.includes(slot.hour))
    .reduce((sum, slot) => sum + slot.price, 0);
  const free = slots.filter((slot) => slot.status === 'available').length;
  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close time picker"
          onPress={onClose}
          style={{ flex: 1 }}
        />
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text weight="bold" style={styles.title}>
                Choose a time
              </Text>
              <Text style={styles.subtitle}>{dateLabel}</Text>
            </View>
            {courts.length > 0 && (
              <View style={styles.courts}>
                {courts.map((court) => {
                  const selected = court.id === courtId;
                  return (
                    <Pressable
                      key={court.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${court.name}, ${court.format} court`}
                      accessibilityState={{ selected }}
                      onPress={() => onCourt(court.id)}
                      style={[styles.court, selected && styles.courtSelected]}
                    >
                      <Text weight="bold" style={styles.courtFormat}>
                        {court.format}
                      </Text>
                      <Text numberOfLines={1} style={styles.courtName}>
                        {court.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
          <View style={styles.legend}>
            {(
              [
                ['Available', styles.dotAvailable],
                ['Booked', styles.dotBooked],
                ['Selected', styles.dotSelected],
              ] as const
            ).map(([label, dot]) => (
              <View key={label} style={styles.legendItem}>
                <View style={[styles.dot, dot]} />
                <Text style={styles.legendText}>{label}</Text>
              </View>
            ))}
            <Text style={styles.hint}>Tap multiple slots to book</Text>
          </View>
          <ScrollView contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false}>
            {loading ? (
              <ActivityIndicator color={c.green} style={{ margin: 24 }} />
            ) : !slots.length ? (
              <Text style={styles.empty}>No time slots for this court on this day.</Text>
            ) : (
              slots.map((slot) => {
                const chosen = hours.includes(slot.hour);
                const open = slot.status === 'available';
                return (
                  <Pressable
                    key={slot.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${slotRange(slot.hour)}, ${
                      open ? money(slot.price) : statusText[slot.status as 'booked' | 'elapsed']
                    }, ${chosen ? 'selected' : open ? 'available' : 'unavailable'}`}
                    accessibilityState={{ selected: chosen, disabled: !open }}
                    disabled={!open}
                    onPress={() => onToggle(slot.hour)}
                    style={[styles.slot, chosen && styles.slotSelected, !open && styles.slotTaken]}
                  >
                    <Text
                      weight="bold"
                      style={[styles.slotTime, !open && styles.takenText]}
                      numberOfLines={1}
                    >
                      {slotRange(slot.hour)}
                    </Text>
                    <View style={styles.slotMeta}>
                      {chosen && <Icon name="checkmark" size={12} color={p.ink} />}
                      <Text style={[styles.slotPrice, !open && styles.takenText]}>
                        {open ? money(slot.price) : statusText[slot.status as 'booked' | 'elapsed']}
                      </Text>
                    </View>
                  </Pressable>
                );
              })
            )}
          </ScrollView>
          <View style={styles.footer}>
            <View style={{ flex: 1 }}>
              <Text weight="bold" style={styles.summary}>
                {hours.length
                  ? `${hours.length} ${hours.length === 1 ? 'hour' : 'hours'} selected`
                  : `${free} slots available`}
              </Text>
              <Text style={styles.subtitle}>
                {hours.length ? `Court total ${money(total)}` : 'Select one or more hours'}
              </Text>
            </View>
            {hours.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear selected times"
                onPress={onClear}
                hitSlop={8}
                style={styles.clear}
              >
                <Text weight="medium" style={styles.clearText}>
                  Clear
                </Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Done choosing times"
              onPress={onClose}
              style={styles.done}
            >
              <Text weight="bold" style={styles.doneText}>
                Done
              </Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0F172A66' },
  sheet: {
    maxHeight: '86%',
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    backgroundColor: c.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: p.line,
    marginTop: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  title: { fontSize: 19, lineHeight: 24, color: p.ink },
  subtitle: { fontSize: 12, lineHeight: 16, color: c.muted },
  courts: { flexDirection: 'row', gap: 6 },
  court: {
    minWidth: 50,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: p.line,
    alignItems: 'center',
  },
  courtSelected: { backgroundColor: p.lime, borderColor: p.lime },
  courtFormat: { fontSize: 13, lineHeight: 16, color: p.ink },
  courtName: { fontSize: 9, lineHeight: 12, color: c.muted, maxWidth: 70 },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 4,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 12, height: 12, borderRadius: 4, borderWidth: 1 },
  dotAvailable: { backgroundColor: c.white, borderColor: '#C9CED6' },
  dotBooked: { backgroundColor: '#E5E8EC', borderColor: '#E5E8EC' },
  dotSelected: { backgroundColor: p.lime, borderColor: p.lime },
  legendText: { fontSize: 11, lineHeight: 15, color: p.ink },
  hint: { fontSize: 11, lineHeight: 15, color: c.muted },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  empty: { flex: 1, textAlign: 'center', fontSize: 13, color: c.muted, padding: 24 },
  slot: {
    width: '31.5%',
    minHeight: 52,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#DCE1E7',
    backgroundColor: c.white,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  slotSelected: { backgroundColor: p.lime, borderColor: '#9BC414' },
  slotTaken: { backgroundColor: '#EEF0F3', borderColor: '#EEF0F3' },
  slotTime: { fontSize: 13, lineHeight: 17, color: p.ink },
  slotMeta: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  slotPrice: { fontSize: 11, lineHeight: 15, color: '#475569' },
  takenText: { color: '#9AA3AF' },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: p.line,
  },
  summary: { fontSize: 14, lineHeight: 19, color: p.ink },
  clear: { paddingHorizontal: 6, paddingVertical: 8 },
  clearText: { fontSize: 13, lineHeight: 18, color: c.danger },
  done: {
    minHeight: 44,
    paddingHorizontal: 26,
    borderRadius: 12,
    backgroundColor: p.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneText: { fontSize: 15, lineHeight: 20, color: p.ink },
});
