import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { dateAfter, dateLabel, timeLabel, money, type Sport, type Venue } from '@kheldim/domain';
import { playSpot as p } from '@kheldim/design-tokens';
import { gateway } from '../lib/gateway';
import { ChoiceSheet } from './ChoiceSheet';
import { PlaySpotIcon, PlaySpotText as Label, usePlaySpotScale } from './PlaySpotPrimitives';
import type { PlaySpotAsset } from '../lib/playspot';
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
  const scale = usePlaySpotScale();
  const u = (n: number) => n * scale;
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
  const field = (name: string, value: string, kind: typeof sheet, icon?: PlaySpotAsset) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={() => setSheet(kind)}
      hitSlop={4}
      style={{
        height: u(kind === 'venue' ? 66 : kind === 'time' ? 54 : 56),
        borderRadius: u(14),
        backgroundColor: p.white,
        borderWidth: u(1),
        borderColor: p.line,
        padding: u(14),
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: u(10),
      }}
    >
      {icon && <PlaySpotIcon name={icon} size={26} scale={scale} />}
      <Label scale={scale} size={19} style={{ flex: 1 }} numberOfLines={3}>
        {value}
        {kind !== 'venue' ? '  ⌄' : ''}
      </Label>
    </Pressable>
  );
  return (
    <View
      testID="quick-book"
      style={{
        height: u(403),
        padding: u(16),
        backgroundColor: p.pale,
        borderRadius: u(20),
        gap: u(16),
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: u(14) }}>
        <Label scale={scale} size={34} weight="bold">
          Quick Book
        </Label>
        <Label scale={scale} size={18}>
          Book your slot in just 2 taps
        </Label>
      </View>
      <View style={{ flexDirection: 'row', gap: u(14), flex: 1, alignItems: 'flex-start' }}>
        {['Sport', 'Venue', 'Date & Time'].map((label, i) => (
          <View
            key={label}
            style={{
              flex: i === 1 ? 240 : i === 0 ? 266 : 262,
              height: u(i === 0 ? 222 : i === 1 ? 232 : 226),
              minWidth: 0,
              backgroundColor: p.white,
              borderRadius: u(16),
              padding: u(14),
              gap: u(16),
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: u(14) }}>
              <View
                style={{
                  width: u(42),
                  height: u(56),
                  borderRadius: u(14),
                  backgroundColor: p.lime,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Label scale={scale} size={22}>
                  {i + 1}
                </Label>
              </View>
              <Label scale={scale} size={20} weight="bold" style={{ flex: 1 }} numberOfLines={1}>
                {label}
              </Label>
            </View>
            {i === 0 ? (
              field(
                'Choose sport',
                sports.find((s) => s.id === sport)?.name ?? 'Futsal',
                'sport',
                'smallBall',
              )
            ) : i === 1 ? (
              field('Choose venue', venue?.name ?? 'Choose venue', 'venue', 'court')
            ) : (
              <View style={{ gap: u(16) }}>
                {field(
                  'Choose date',
                  date === dateAfter(0)
                    ? `Today, ${dateLabel(date).split(', ')[1]}`
                    : dateLabel(date),
                  'date',
                  'calendar',
                )}
                {field(
                  'Choose time',
                  selectedSlot
                    ? `◷  ${timeLabel(selectedSlot.startsAt)}`
                    : slots.isPending
                      ? 'Loading…'
                      : 'See times',
                  'time',
                )}
              </View>
            )}
          </View>
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Book Now"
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
        style={{
          height: u(64),
          borderRadius: u(14),
          backgroundColor: p.lime,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: venue ? 1 : 0.45,
        }}
      >
        <Label scale={scale} size={26} weight="bold">
          Book Now →
        </Label>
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
