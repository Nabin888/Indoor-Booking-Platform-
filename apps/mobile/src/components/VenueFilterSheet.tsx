import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Sport, Venue } from '@kheldim/domain';
import { colors as c, playSpotHome as p } from '@kheldim/design-tokens';
import { Icon, Text } from './ui';
import {
  amenityOptions,
  defaultFilters,
  normalize,
  searchVenues,
  type PriceBand,
  type VenueFilters,
  type VenueSort,
} from '../lib/venue-search';

const sorts: { id: VenueSort; label: string }[] = [
  { id: 'recommended', label: 'Recommended' },
  { id: 'nearest', label: 'Nearest' },
  { id: 'price', label: 'Lowest price' },
  { id: 'rating', label: 'Top rated' },
];
const distances: { id: number | null; label: string }[] = [
  { id: null, label: 'Any distance' },
  { id: 2, label: '< 2 km' },
  { id: 5, label: '< 5 km' },
  { id: 10, label: '< 10 km' },
];
const prices: { id: PriceBand; label: string }[] = [
  { id: 'any', label: 'Any price' },
  { id: 'under1000', label: 'Under NPR 1,000' },
  { id: '1000to1500', label: 'NPR 1,000 – 1,500' },
  { id: 'over1500', label: 'Above NPR 1,500' },
];
const ratings: { id: number | null; label: string }[] = [
  { id: null, label: 'Any rating' },
  { id: 4, label: '4.0+' },
  { id: 4.5, label: '4.5+' },
];

function Chip({
  label,
  selected,
  onPress,
  icon,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      {icon && <Icon name={icon} size={14} color={selected ? c.white : p.ink} />}
      <Text weight="medium" style={[styles.chipText, selected && { color: c.white }]}>
        {label}
      </Text>
    </Pressable>
  );
}

function Group({ title, children }: React.PropsWithChildren<{ title: string }>) {
  return (
    <View style={styles.group}>
      <Text weight="bold" style={styles.groupTitle}>
        {title}
      </Text>
      <View style={styles.chips}>{children}</View>
    </View>
  );
}

export function VenueFilterSheet({
  visible,
  filters,
  query,
  venues,
  sports,
  onApply,
  onClose,
}: {
  visible: boolean;
  filters: VenueFilters;
  query: string;
  venues: Venue[];
  sports: Sport[];
  onApply: (filters: VenueFilters) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(filters);
  useEffect(() => {
    if (visible) setDraft(filters);
  }, [visible, filters]);
  const set = <K extends keyof VenueFilters>(key: K, value: VenueFilters[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const count = searchVenues(venues, sports, query, draft).length;
  const amenities = amenityOptions(venues);
  const hasAmenity = (name: string) =>
    draft.amenities.some((a) => normalize(a) === normalize(name));

  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close filters"
          onPress={onClose}
          style={{ flex: 1 }}
        />
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text weight="bold" style={styles.title}>
              Filters
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close filters"
              onPress={onClose}
              hitSlop={8}
              style={styles.close}
            >
              <Icon name="close" size={20} color={p.ink} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <Group title="Sort by">
              {sorts.map((item) => (
                <Chip
                  key={item.id}
                  label={item.label}
                  selected={draft.sort === item.id}
                  onPress={() => set('sort', item.id)}
                />
              ))}
            </Group>
            <Group title="Sport">
              <Chip
                label="All sports"
                selected={draft.sportId === 'all'}
                onPress={() => set('sportId', 'all')}
              />
              {sports.map((sport) => (
                <Chip
                  key={sport.id}
                  label={sport.name}
                  selected={draft.sportId === sport.id}
                  onPress={() => set('sportId', sport.id)}
                />
              ))}
            </Group>
            <Group title="Distance">
              {distances.map((item) => (
                <Chip
                  key={item.label}
                  label={item.label}
                  selected={draft.maxDistance === item.id}
                  onPress={() => set('maxDistance', item.id)}
                />
              ))}
            </Group>
            <Group title="Price per hour">
              {prices.map((item) => (
                <Chip
                  key={item.id}
                  label={item.label}
                  selected={draft.price === item.id}
                  onPress={() => set('price', item.id)}
                />
              ))}
            </Group>
            <Group title="Rating">
              {ratings.map((item) => (
                <Chip
                  key={item.label}
                  label={item.label}
                  icon={item.id ? 'star' : undefined}
                  selected={draft.minRating === item.id}
                  onPress={() => set('minRating', item.id)}
                />
              ))}
            </Group>
            {amenities.length > 0 && (
              <Group title="Amenities">
                {amenities.map((name) => (
                  <Chip
                    key={name}
                    label={name}
                    icon={hasAmenity(name) ? 'checkmark' : undefined}
                    selected={hasAmenity(name)}
                    onPress={() =>
                      set(
                        'amenities',
                        hasAmenity(name)
                          ? draft.amenities.filter((a) => normalize(a) !== normalize(name))
                          : [...draft.amenities, name],
                      )
                    }
                  />
                ))}
              </Group>
            )}
          </ScrollView>
          <View style={styles.footer}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Reset filters"
              onPress={() => setDraft(defaultFilters)}
              style={styles.reset}
            >
              <Text weight="bold" style={styles.resetText}>
                Reset
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Show ${count} venues`}
              onPress={() => onApply(draft)}
              style={styles.apply}
            >
              <Text weight="bold" style={styles.applyText}>
                {count === 0
                  ? 'No venues match'
                  : `Show ${count} ${count === 1 ? 'venue' : 'venues'}`}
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
    backgroundColor: c.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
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
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 6,
  },
  title: { fontSize: 20, lineHeight: 26, color: p.ink },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: p.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { paddingHorizontal: 20, paddingBottom: 16, gap: 18 },
  group: { gap: 10 },
  groupTitle: { fontSize: 14, lineHeight: 19, color: p.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: p.line,
    backgroundColor: c.white,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  chipSelected: { backgroundColor: c.navy, borderColor: c.navy },
  chipText: { fontSize: 13, lineHeight: 18, color: p.ink },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: p.line,
  },
  reset: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: p.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetText: { fontSize: 15, lineHeight: 20, color: p.ink },
  apply: {
    flex: 2,
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: p.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyText: { fontSize: 15, lineHeight: 20, color: p.ink },
});
