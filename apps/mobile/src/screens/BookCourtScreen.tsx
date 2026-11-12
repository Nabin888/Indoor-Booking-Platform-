import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { colors as c, playSpotHome as p } from '@kheldim/design-tokens';
import { Icon, State, Text } from '../components/ui';
import { QuickBook } from '../components/QuickBook';
import {
  FeaturedArenaCard,
  NearbyPlayCard,
  useTodayAvailability,
} from '../components/BookVenueCards';
import { gateway } from '../lib/gateway';
import { useApp } from '../lib/state';

type Filter = 'all' | 'near2' | 'near5' | 'open';

/**
 * The Book Court screen. Without `sportId` it lists every venue (Book Now tab); with one it
 * opens on that sport, and Quick Book's sport choice then drives every list on the screen.
 */
export default function BookCourtScreen({ sportId }: { sportId?: string }) {
  const { width } = useWindowDimensions();
  const [pageWidth, setPageWidth] = useState<number>();
  const venues = useQuery({ queryKey: ['venues'], queryFn: gateway.venues });
  const { data: sports = [] } = useQuery({ queryKey: ['sports'], queryFn: gateway.sports });
  const user = useApp((s) => s.user);
  const [sport, setSport] = useState(sportId ?? 'futsal');
  const [filter, setFilter] = useState<Filter>('all');
  const onlySport = sportId ? sport : undefined;
  const sportName = sports.find((item) => item.id === sport)?.name ?? 'Sport';
  const all = (venues.data ?? [])
    .filter((venue) => !onlySport || venue.courts.some((court) => court.sportId === onlySport))
    .sort((a, b) => a.distance - b.distance);
  const availability = useTodayAvailability(all, onlySport);
  const nearby = all.filter((venue) =>
    filter === 'near2'
      ? venue.distance < 2
      : filter === 'near5'
        ? venue.distance < 5
        : filter === 'open'
          ? availability[venue.id]?.status === 'now'
          : true,
  );
  const featured = all.filter((venue) => venue.featured);
  const screenWidth = pageWidth ?? width;
  const cardWidth = Math.min(300, (screenWidth - 16) * 0.74);
  const chips: { id: Filter; label: string }[] = [
    { id: 'all', label: `All Nearby (${all.length})` },
    { id: 'near2', label: '< 2 km' },
    { id: 'near5', label: '< 5 km' },
    { id: 'open', label: 'Open Now' },
  ];
  const viewAll = () =>
    router.push({ pathname: '/explore', params: { sportId: onlySport ?? 'all' } });

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={styles.screen}
      onLayout={({ nativeEvent }) => setPageWidth(nativeEvent.layout.width)}
    >
      <View style={styles.header}>
        {sportId && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            hitSlop={6}
            style={styles.back}
          >
            <Icon name="chevron-back" size={22} color={p.ink} />
          </Pressable>
        )}
        <View style={styles.logo}>
          {/* Plain glyph: the shared Icon swaps "football" for the sport photo. */}
          <Ionicons name="football" size={22} color={c.white} />
        </View>
        <View style={{ flex: 1 }}>
          <Text weight="medium" style={styles.brand}>
            KHELDIM NEPAL
          </Text>
          <Text weight="medium" numberOfLines={1} style={styles.headerTitle}>
            {onlySport ? `${sportName} Courts` : 'Book Court'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Notifications"
          onPress={() => router.push('/account/notifications')}
          style={styles.headerButton}
        >
          <Icon name="notifications-outline" size={23} color={p.ink} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="My profile"
          onPress={() => router.push('/profile')}
          style={styles.avatar}
        >
          {user?.name ? (
            <Text weight="bold" style={styles.avatarText}>
              {user.name.trim().charAt(0).toUpperCase()}
            </Text>
          ) : (
            <Icon name="person" size={18} color={c.muted} />
          )}
        </Pressable>
      </View>
      <ScrollView
        testID={onlySport ? `sport-${onlySport}` : 'book-now'}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        <QuickBook
          sports={sports}
          venues={venues.data ?? []}
          sport={sport}
          onSport={(id) => {
            setSport(id);
            setFilter('all');
          }}
          compact
        />

        <View style={styles.sectionHead}>
          <Icon name="flash-outline" size={22} color={p.ink} />
          <Text weight="bold" style={styles.sectionTitle}>
            Instant Play Nearby
          </Text>
          <Pressable accessibilityRole="button" onPress={viewAll} hitSlop={8}>
            <Text style={styles.viewAll}>View all</Text>
          </Pressable>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.bleed}
          contentContainerStyle={styles.chips}
        >
          {chips.map((chip) => {
            const selected = filter === chip.id;
            return (
              <Pressable
                key={chip.id}
                accessibilityRole="button"
                accessibilityLabel={`Show ${chip.label}`}
                accessibilityState={{ selected }}
                onPress={() => setFilter(chip.id)}
                style={[styles.chip, selected && styles.chipSelected]}
              >
                <Text weight="medium" style={[styles.chipText, selected && { color: c.white }]}>
                  {chip.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        {venues.isPending || venues.error ? (
          <State
            loading={venues.isPending}
            error={venues.error}
            onRetry={() => void venues.refetch()}
          />
        ) : !all.length ? (
          <View style={styles.empty}>
            <Icon name="search-outline" size={26} color={c.muted} />
            <Text weight="bold" style={styles.emptyTitle}>
              No {sportName.toLowerCase()} venues yet
            </Text>
            <Text style={styles.emptyText}>
              We’re adding more venues across Nepal. Try another sport for now.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/explore', params: { sportId: 'all' } })}
              style={styles.emptyButton}
            >
              <Text weight="bold" style={styles.emptyButtonText}>
                Browse all sports
              </Text>
            </Pressable>
          </View>
        ) : !nearby.length ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              {filter === 'open'
                ? 'No courts have a slot starting within the hour. Try “All Nearby”.'
                : 'No venues in this distance yet.'}
            </Text>
          </View>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={cardWidth + 12}
            decelerationRate="fast"
            style={styles.bleed}
            contentContainerStyle={styles.cards}
          >
            {nearby.map((venue) => (
              <NearbyPlayCard
                key={venue.id}
                venue={venue}
                availability={availability[venue.id]}
                width={cardWidth}
              />
            ))}
          </ScrollView>
        )}

        {featured.length > 0 && (
          <>
            <View style={styles.sectionHead}>
              <Icon name="ribbon-outline" size={22} color={c.green} />
              <Text weight="bold" style={styles.sectionTitle}>
                Featured Arenas
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={viewAll}
                hitSlop={8}
                style={styles.seeAll}
              >
                <Text style={styles.viewAll}>See all</Text>
                <Icon name="chevron-forward" size={14} color={c.muted} />
              </Pressable>
            </View>
            <View style={{ gap: 16 }}>
              {featured.map((venue) => (
                <FeaturedArenaCard
                  key={venue.id}
                  venue={venue}
                  availability={availability[venue.id]}
                />
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F8F5' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: c.white,
  },
  back: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: p.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: c.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: { fontSize: 12, lineHeight: 15, letterSpacing: 1.2, color: c.muted },
  headerTitle: { fontSize: 17, lineHeight: 22, color: p.ink },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#E8EBE4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 15, lineHeight: 20, color: p.ink },
  content: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 40, gap: 16 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  sectionTitle: { flex: 1, fontSize: 19, lineHeight: 25, letterSpacing: -0.4, color: p.ink },
  viewAll: { fontSize: 13, lineHeight: 18, color: c.muted },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  bleed: { marginHorizontal: -16 },
  chips: { paddingHorizontal: 16, gap: 8 },
  chip: {
    minHeight: 38,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: p.line,
    backgroundColor: c.white,
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: c.navy, borderColor: c.navy },
  chipText: { fontSize: 14, lineHeight: 19, color: p.ink },
  cards: { paddingHorizontal: 16, gap: 12 },
  empty: {
    alignItems: 'center',
    gap: 8,
    padding: 18,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: p.line,
    backgroundColor: c.white,
  },
  emptyTitle: { fontSize: 15, lineHeight: 21, color: p.ink },
  emptyText: { fontSize: 13, lineHeight: 19, color: c.muted, textAlign: 'center' },
  emptyButton: {
    marginTop: 4,
    minHeight: 40,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: p.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyButtonText: { fontSize: 13, lineHeight: 18, color: p.ink },
});
