import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { dateAfter, dateLabel, money, type Sport, type Venue } from '@kheldim/domain';
import { playSpotHome as p } from '@kheldim/design-tokens';
import { DEMO, gateway } from '../lib/gateway';
import {
  defaultHours,
  demoSlots,
  fromLive,
  keepAvailable,
  quickCourts,
  timeFieldLabel,
} from '../lib/quick-book';
import { TimeSlotSheet } from './TimeSlotSheet';
import { ChoiceSheet } from './ChoiceSheet';
import { SportIcon } from './SportIcon';
import { PlaySpotIcon } from './PlaySpotPrimitives';
import { Icon, Text } from './ui';
import { CtaArrow, CtaGlow, CtaShine, useCtaBeat } from './CtaHighlight';

// A deeper lime than the button, so the glow shows against the pale Quick Book card.
const GLOW_COLOR = '#A8D60F';

export function QuickBook({
  sports,
  venues,
  sport,
  onSport,
  compact = false,
  wave = false,
}: {
  sports: Sport[];
  venues: Venue[];
  sport: string;
  onSport: (id: string) => void;
  /** Single-line field values, as on the Book Court tab. */
  compact?: boolean;
  /** Breathe, glow, shine and nudge the Book Now button to draw attention (Home). */
  wave?: boolean;
}) {
  const [venueId, setVenue] = useState('baneshwor-recreation');
  const [date, setDate] = useState(dateAfter(0));
  const [courtPick, setCourtPick] = useState('');
  // null = follow the default pick (10 AM or the first free hour) until the user chooses.
  const [hoursPick, setHoursPick] = useState<number[] | null>(null);
  const [sheet, setSheet] = useState<'sport' | 'venue' | 'date' | 'time' | null>(null);
  const options = venues.filter((v) => v.courts.some((c) => c.sportId === sport));
  const venue = options.find((v) => v.id === venueId) ?? options[0];
  const beat = useCtaBeat(wave && !!venue);
  // Same courts and availability as the booking screen this opens, so a free slot stays free.
  const courts = venue ? quickCourts(DEMO, venue.courts, sport) : [];
  const courtId = courts.some((c) => c.id === courtPick)
    ? courtPick
    : DEMO
      ? 'court-2'
      : (courts[0]?.id ?? '');
  const live = useQuery({
    queryKey: ['slots', venue?.id, courtId, date],
    queryFn: () => gateway.slots(venue!.id, courtId, date),
    enabled: !DEMO && !!venue && !!courtId,
    staleTime: 30000,
  });
  const slots =
    !venue || !courtId
      ? []
      : DEMO
        ? demoSlots(courtId, date, dateAfter(0))
        : live.data
          ? fromLive(live.data)
          : [];
  const loadingSlots = !DEMO && !!venue && !!courtId && live.isPending;
  const hours = hoursPick === null ? defaultHours(slots) : keepAvailable(hoursPick, slots);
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
          : [];
  const choose = (id: string) => {
    if (sheet === 'sport') {
      onSport(id);
      setVenue('');
      setCourtPick('');
    } else if (sheet === 'venue') {
      setVenue(id);
      setCourtPick('');
    } else if (sheet === 'date') setDate(id);
    setHoursPick(null);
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
    <View testID="quick-book" style={[styles.card, compact && styles.compactCard]}>
      <Text weight="bold" style={styles.title}>
        Quick Book
      </Text>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose sport"
          onPress={() => setSheet('sport')}
          style={styles.field}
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
          style={[styles.field, styles.arenaField]}
        >
          <PlaySpotIcon name="court" size={20} scale={1} />
          <View style={styles.fieldCopy}>
            <Text style={styles.fieldLabel}>Arenas</Text>
            <Text
              weight="bold"
              style={compact ? styles.fieldText : styles.venueText}
              numberOfLines={compact ? 1 : 2}
            >
              {venue?.name ?? 'Choose venue'}
            </Text>
          </View>
          <Icon name="chevron-down" size={12} color={p.ink} />
        </Pressable>
      </View>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose date"
          onPress={() => setSheet('date')}
          style={styles.field}
        >
          <Icon name="calendar-outline" size={26} color={p.ink} />
          <View style={styles.fieldCopy}>
            <Text style={styles.fieldLabel}>Date</Text>
            <Text
              weight="bold"
              style={compact ? styles.fieldText : styles.dateText}
              numberOfLines={compact ? 1 : undefined}
            >
              {dateTitle}
            </Text>
          </View>
          <Icon name="chevron-down" size={12} color={p.ink} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose time"
          onPress={() => setSheet('time')}
          style={styles.field}
        >
          <Icon name="time-outline" size={28} color={p.ink} />
          <View style={styles.fieldCopy}>
            <Text style={styles.fieldLabel}>
              {hours.length > 1 ? `Time · ${hours.length} hrs` : 'Time'}
            </Text>
            <Text weight="bold" style={styles.fieldText} numberOfLines={1}>
              {hours.length
                ? timeFieldLabel(hours)
                : !venue || !courtId
                  ? 'Not available'
                  : loadingSlots
                    ? 'Loading…'
                    : 'Choose time'}
            </Text>
          </View>
          <Icon name="chevron-down" size={12} color={p.ink} />
        </Pressable>
      </View>
      <CtaGlow beat={beat} color={GLOW_COLOR} radius={9}>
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
                ...(courtId ? { court: courtId } : {}),
                ...(hours.length ? { hours: hours.join(',') } : {}),
              },
            })
          }
          style={[styles.book, wave && styles.bookClip, !venue && { opacity: 0.45 }]}
        >
          <CtaShine beat={beat} />
          <Text weight="bold" style={styles.bookText}>
            Book Now
          </Text>
          <CtaArrow beat={beat}>
            <Icon name="arrow-forward" size={23} color={p.ink} />
          </CtaArrow>
        </Pressable>
      </CtaGlow>
      <ChoiceSheet
        title={
          sheet === 'sport'
            ? 'Choose your sport'
            : sheet === 'venue'
              ? 'Choose your venue'
              : 'Choose a date'
        }
        visible={sheet !== null && sheet !== 'time'}
        options={choices}
        selected={sheet === 'sport' ? sport : sheet === 'venue' ? venue?.id : date}
        onSelect={choose}
        onClose={() => setSheet(null)}
      />
      <TimeSlotSheet
        visible={sheet === 'time'}
        dateLabel={`${dateTitle} · ${venue?.name ?? ''}`}
        courts={courts}
        courtId={courtId}
        onCourt={(id) => {
          setCourtPick(id);
          // Keep the chosen hours that are also free on the new court.
          setHoursPick(hours);
        }}
        slots={slots}
        loading={loadingSlots}
        hours={hours}
        onToggle={(hour) =>
          setHoursPick(hours.includes(hour) ? hours.filter((h) => h !== hour) : [...hours, hour])
        }
        onClear={() => setHoursPick([])}
        onClose={() => setSheet(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 8, backgroundColor: p.pale, borderRadius: 12, gap: 6 },
  compactCard: { padding: 14, borderRadius: 18, gap: 10 },
  title: { fontSize: 22, lineHeight: 25, letterSpacing: -0.8, color: p.ink },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  field: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 3,
    backgroundColor: p.white,
    gap: 4,
  },
  fieldCopy: { flex: 1, minWidth: 0, gap: 2 },
  arenaField: { gap: 1 },
  fieldLabel: { fontSize: 11, lineHeight: 14, color: p.muted },
  fieldText: { fontSize: 15, lineHeight: 19, color: p.ink },
  venueText: { fontSize: 12, lineHeight: 14, color: p.ink },
  dateText: { fontSize: 13, lineHeight: 17, color: p.ink },
  book: {
    minHeight: 40,
    borderRadius: 9,
    backgroundColor: p.lime,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
    gap: 12,
  },
  bookClip: { overflow: 'hidden' },
  bookText: { fontSize: 18, lineHeight: 24, color: p.ink },
});
