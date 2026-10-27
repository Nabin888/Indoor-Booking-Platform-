import React, { useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { dateAfter, dateLabel, timeLabel, money, type Sport, type Venue } from '@kheldim/domain';
import { playSpotHome as p } from '@kheldim/design-tokens';
import { gateway } from '../lib/gateway';
import { ChoiceSheet } from './ChoiceSheet';
import { SportIcon } from './SportIcon';
import { PlaySpotIcon } from './PlaySpotPrimitives';
import { Icon, Text } from './ui';

export function QuickBook({
  sports,
  venues,
  sport,
  onSport,
}: {
  sports: Sport[];
  venues: Venue[];
  sport: string;
  onSport: (id: string) => void;
}) {
  const { fontScale } = useWindowDimensions();
  const largeText = fontScale > 1.2;
  const [venueId, setVenue] = useState('baneshwor-recreation');
  const [date, setDate] = useState(dateAfter(0));
  const [slotId, setSlot] = useState('');
  const [sheet, setSheet] = useState<'sport' | 'venue' | 'date' | 'time' | null>(null);
  const options = venues.filter((v) => v.courts.some((c) => c.sportId === sport));
  const venue = options.find((v) => v.id === venueId) ?? options[0];
  const court = venue?.courts.find((c) => c.sportId === sport);
  const slots = useQuery({
    queryKey: ['slots', venue?.id, court?.id, date],
    queryFn: () => gateway.slots(venue!.id, court!.id, date),
    enabled: !!venue && !!court,
    staleTime: 30000,
  });
  const available = slots.data?.filter((s) => s.available) ?? [];
  const selectedSlot =
    available.find((s) => s.id === slotId) ??
    available.find((s) => timeLabel(s.startsAt) === '10:00 AM') ??
    available[0];
  const choices =
    sheet === 'sport'
      ? sports.map((s) => ({ id: s.id, label: s.name }))
      : sheet === 'venue'
        ? options.map((v) => ({
            id: v.id,
            label: v.name,
            detail: `${v.location} · from ${money(v.startingPrice)}/hr`,
          }))
        : sheet === 'date'
          ? Array.from({ length: 14 }, (_, i) => ({
              id: dateAfter(i),
              label: dateLabel(dateAfter(i)),
            }))
          : available.map((s) => ({
              id: s.id,
              label: `${timeLabel(s.startsAt)} – ${timeLabel(s.endsAt)}`,
              detail: money(s.price),
            }));
  const choose = (id: string) => {
    if (sheet === 'sport') {
      onSport(id);
      setVenue('');
      setSlot('');
    } else if (sheet === 'venue') {
      setVenue(id);
      setSlot('');
    } else if (sheet === 'date') {
      setDate(id);
      setSlot('');
    } else setSlot(id);
  };
  const selectedDate = new Date(`${date}T12:00:00+05:45`);
  const shortDate = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kathmandu',
    day: 'numeric',
    month: 'short',
  }).format(selectedDate);
  const weekday = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kathmandu',
    weekday: 'short',
  }).format(selectedDate);
  const dateTitle = `${date === dateAfter(0) ? 'Today' : weekday}, ${shortDate}`;
  return (
    <View testID="quick-book" style={styles.card}>
      <Text weight="bold" style={styles.title}>
        Quick Book
      </Text>
      <View style={[styles.row, largeText && styles.stacked]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose sport"
          onPress={() => setSheet('sport')}
          style={[styles.field, largeText && styles.wideField]}
        >
          <SportIcon sportId={sport} size={25} />
          <View style={styles.fieldCopy}>
            <Text style={styles.fieldLabel}>Sport</Text>
            <Text weight="bold" style={styles.fieldText} numberOfLines={2}>
              {sports.find((s) => s.id === sport)?.name ?? 'Futsal'}
            </Text>
          </View>
          <Icon name="chevron-down" size={12} color={p.ink} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose venue"
          onPress={() => setSheet('venue')}
          style={[styles.field, styles.arenaField, largeText && styles.wideField]}
        >
          <PlaySpotIcon name="court" size={20} scale={1} />
          <View style={styles.fieldCopy}>
            <Text style={styles.fieldLabel}>Arenas</Text>
            <Text weight="bold" style={styles.venueText} numberOfLines={2}>
              {venue?.name ?? 'Choose venue'}
            </Text>
          </View>
          <Icon name="chevron-down" size={12} color={p.ink} />
        </Pressable>
      </View>
      <View style={[styles.row, largeText && styles.stacked]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose date"
          onPress={() => setSheet('date')}
          style={[styles.field, largeText && styles.wideField]}
        >
          <Icon name="calendar-outline" size={26} color={p.ink} />
          <View style={styles.fieldCopy}>
            <Text style={styles.fieldLabel}>Date</Text>
            <Text weight="bold" style={styles.dateText}>
              {dateTitle}
            </Text>
          </View>
          <Icon name="chevron-down" size={12} color={p.ink} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose time"
          onPress={() => setSheet('time')}
          style={[styles.field, largeText && styles.wideField]}
        >
          <Icon name="time-outline" size={28} color={p.ink} />
          <View style={styles.fieldCopy}>
            <Text style={styles.fieldLabel}>Time</Text>
            <Text weight="bold" style={styles.fieldText}>
              {selectedSlot
                ? timeLabel(selectedSlot.startsAt)
                : slots.isPending
                  ? 'Loading…'
                  : 'Choose time'}
            </Text>
          </View>
          <Icon name="chevron-down" size={12} color={p.ink} />
        </Pressable>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Book Now"
        accessibilityState={{ disabled: !venue }}
        disabled={!venue}
        onPress={() =>
          venue &&
          router.push({
            pathname: '/venue/[id]',
            params: {
              id: venue.id,
              sportId: sport,
              date,
              ...(selectedSlot ? { slotId: selectedSlot.id } : {}),
            },
          })
        }
        style={[styles.book, !venue && { opacity: 0.45 }]}
      >
        <Text weight="bold" style={styles.bookText}>
          Book Now
        </Text>
        <Icon name="arrow-forward" size={23} color={p.ink} />
      </Pressable>
      <ChoiceSheet
        title={
          sheet === 'sport'
            ? 'Choose your sport'
            : sheet === 'venue'
              ? 'Choose your venue'
              : sheet === 'date'
                ? 'Choose a date'
                : 'Choose a time'
        }
        visible={sheet !== null}
        options={choices}
        selected={
          sheet === 'sport'
            ? sport
            : sheet === 'venue'
              ? venue?.id
              : sheet === 'date'
                ? date
                : selectedSlot?.id
        }
        onSelect={choose}
        onClose={() => setSheet(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 8, backgroundColor: p.pale, borderRadius: 12, gap: 8 },
  title: { fontSize: 23, lineHeight: 28, letterSpacing: -0.8, color: p.ink },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  stacked: { flexDirection: 'column' },
  wideField: { flexBasis: 'auto' },
  field: {
    flex: 1,
    minWidth: 0,
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 4,
    backgroundColor: p.white,
    gap: 4,
  },
  fieldCopy: { flex: 1, minWidth: 0, gap: 2 },
  arenaField: { gap: 1 },
  fieldLabel: { fontSize: 11, lineHeight: 14, color: p.muted },
  fieldText: { fontSize: 15, lineHeight: 19, color: p.ink },
  venueText: { fontSize: 12, lineHeight: 16, color: p.ink },
  dateText: { fontSize: 13, lineHeight: 17, color: p.ink },
  book: {
    minHeight: 44,
    borderRadius: 9,
    backgroundColor: p.lime,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 12,
  },
  bookText: { fontSize: 18, lineHeight: 24, color: p.ink },
});
