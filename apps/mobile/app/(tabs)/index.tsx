import React, { useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { playSpotHome as p } from '@kheldim/design-tokens';
import { State, Icon, Text } from '../../src/components/ui';
import { QuickBook } from '../../src/components/QuickBook';
import { PlaySpotIcon } from '../../src/components/PlaySpotPrimitives';
import { HomeVenueCard } from '../../src/components/HomeVenueCard';
import { SportIcon } from '../../src/components/SportIcon';
import { gateway } from '../../src/lib/gateway';
import { useApp } from '../../src/lib/state';
import { hasHomeVenuePhoto } from '../../src/lib/images';

const sportsRow = [
  { id: 'futsal', title: 'Futsal' },
  { id: 'cricket', title: 'Cricsal' },
  { id: 'badminton', title: 'Badminton' },
  { id: 'basketball', title: 'Basketball' },
  { id: 'all', title: 'More' },
];

export default function Home() {
  const { width } = useWindowDimensions();
  const [pageWidth, setPageWidth] = useState<number>();
  const [carouselWidth, setCarouselWidth] = useState<number>();
  const screenWidth = pageWidth ?? (Platform.OS === 'web' ? Math.min(width, 960) : width);
  const contentWidth = screenWidth - 32;
  const sportWidth = (contentWidth - 24) / 5;
  const sportCircleSize = Math.min(screenWidth > 600 ? 64 : 52, sportWidth);
  const visibleWidth = carouselWidth ?? screenWidth;
  // The measured full-bleed carousel contains a 16px leading inset and a 10px gap.
  // After the first card, exactly 45% of the next equal-width card remains visible.
  const cardWidth =
    visibleWidth <= 600
      ? (visibleWidth - 16 - 10) / 1.45
      : Math.min(320, (visibleWidth - 32 - 20) / 3);
  const {
    data: venues = [],
    isPending,
    error,
    refetch,
  } = useQuery({
    queryKey: ['venues'],
    queryFn: gateway.venues,
  });
  const { data: sports = [] } = useQuery({ queryKey: ['sports'], queryFn: gateway.sports });
  const offline = useApp((s) => s.offline);
  const [sport, setSport] = useState('futsal');
  const nearby = venues
    .filter((venue) => venue.courts.some((court) => court.sportId === sport))
    .sort(
      (a, b) =>
        a.distance - b.distance ||
        Number(hasHomeVenuePhoto(b.id)) - Number(hasHomeVenuePhoto(a.id)) ||
        Number(!a.image.trim()) - Number(!b.image.trim()),
    )
    .slice(0, 6);
  const nearbySport =
    sportsRow.find((item) => item.id === sport)?.title ??
    sports.find((item) => item.id === sport)?.name ??
    'Futsal';
  const explore = (sportId = 'all') => router.push({ pathname: '/explore', params: { sportId } });
  const heading = (title: string) => (
    <View style={styles.sectionHeading}>
      <Text weight="bold" style={styles.sectionTitle}>
        {title}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`See all ${title.toLowerCase()}`}
        hitSlop={6}
        onPress={() => explore()}
        style={styles.seeAll}
      >
        <Text weight="medium" style={styles.seeAllText}>
          See All
        </Text>
        <Icon name="arrow-forward" size={15} color={p.muted} />
      </Pressable>
    </View>
  );

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={styles.screen}
      onLayout={({ nativeEvent }) => setPageWidth(nativeEvent.layout.width)}
    >
      <ScrollView
        testID="playspot-home"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        <View testID="home-primary" style={styles.primary}>
          <View testID="playspot-header" style={styles.header}>
            <View style={styles.brand}>
              <View style={styles.brandMark}>
                <PlaySpotIcon name="logo" size={29} scale={1} />
              </View>
              <View style={styles.brandCopy}>
                <Text weight="bold" style={styles.brandName} numberOfLines={1}>
                  Play
                  <Text weight="bold" style={[styles.brandName, { color: p.lime }]}>
                    Spot
                  </Text>
                </Text>
                <Text weight="medium" style={styles.tagline}>
                  BOOK · PLAY · ENJOY
                </Text>
              </View>
            </View>
            <View style={styles.headerActions}>
              {(
                [
                  { name: 'bell', label: 'Notifications', route: '/account/notifications' },
                  { name: 'user', label: 'My profile', route: '/profile' },
                ] as const
              ).map((item) => (
                <Pressable
                  key={item.name}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  onPress={() => router.push(item.route)}
                  style={styles.headerButton}
                >
                  <PlaySpotIcon name={item.name} size={24} scale={1} />
                </Pressable>
              ))}
            </View>
          </View>

          <View testID="home-search" style={styles.searchRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search venues"
              onPress={() => explore()}
              style={styles.search}
            >
              <PlaySpotIcon name="search" size={25} scale={1} />
              <Text
                style={[styles.searchText, screenWidth < 375 && { fontSize: 13 }]}
                numberOfLines={1}
              >
                Search location, venue or sport...
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Filter courts"
              onPress={() => explore()}
              style={styles.filter}
            >
              <PlaySpotIcon name="filter" size={22} scale={1} />
            </Pressable>
          </View>

          <QuickBook sports={sports} venues={venues} sport={sport} onSport={setSport} />

          <View testID="home-sports" style={styles.section}>
            {heading('Sports')}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.carousel}
              contentContainerStyle={styles.sportList}
            >
              {sportsRow.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Find ${item.title} courts`}
                  accessibilityState={{ selected: sport === item.id }}
                  onPress={() => {
                    if (item.id !== 'all') setSport(item.id);
                    explore(item.id);
                  }}
                  style={[styles.sport, { width: sportWidth }]}
                >
                  <View
                    style={[
                      styles.sportCircle,
                      {
                        width: sportCircleSize,
                        height: sportCircleSize,
                        borderRadius: sportCircleSize / 2,
                        backgroundColor: sport === item.id ? p.lime : p.surface,
                        borderColor: sport === item.id ? '#E6F8A8' : p.surface,
                      },
                    ]}
                  >
                    {item.id === 'all' ? (
                      <Icon name="ellipsis-horizontal" size={26} color={p.ink} />
                    ) : (
                      <SportIcon sportId={item.id} size={sportCircleSize * 0.66} />
                    )}
                  </View>
                  <Text
                    weight={sport === item.id ? 'bold' : 'regular'}
                    style={styles.sportName}
                    numberOfLines={1}
                  >
                    {item.title}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>

          {isPending || error ? (
            <State loading={isPending} error={error} onRetry={() => void refetch()} />
          ) : (
            <View testID="home-nearby" style={styles.section}>
              <View style={{ gap: 2 }}>
                {heading('Instant Nearby Courts')}
                <Text style={styles.sectionHint}>{nearbySport} courts within 5 km</Text>
              </View>
              <ScrollView
                testID="nearby-carousel"
                horizontal
                showsHorizontalScrollIndicator={false}
                onLayout={({ nativeEvent }) => setCarouselWidth(nativeEvent.layout.width)}
                snapToInterval={cardWidth + 10}
                snapToAlignment="start"
                decelerationRate="fast"
                disableIntervalMomentum
                style={styles.carousel}
                contentContainerStyle={styles.cardList}
              >
                {nearby.map((venue) => (
                  <HomeVenueCard
                    key={venue.id}
                    venue={venue}
                    width={cardWidth}
                    photoHeight={cardWidth * (300 / 578)}
                  />
                ))}
              </ScrollView>
            </View>
          )}
        </View>

        {offline && (
          <Text style={styles.sectionHint}>Offline · showing saved venues. Reconnect to book.</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: p.white },
  content: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 36 },
  primary: { gap: 12 },
  header: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  brand: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: p.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandCopy: { flexShrink: 1, minWidth: 0, gap: 1 },
  brandName: { fontSize: 25, lineHeight: 31, letterSpacing: -1, color: p.ink },
  tagline: { fontSize: 7, lineHeight: 10, letterSpacing: 1.8, color: p.muted },
  headerActions: { flexDirection: 'row', gap: 6 },
  headerButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: p.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: {
    flex: 1,
    minHeight: 52,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: p.line,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchText: { flex: 1, fontSize: 14, lineHeight: 20, color: p.muted },
  filter: {
    width: 44,
    minHeight: 52,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: p.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { gap: 8, marginTop: 4 },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: { flex: 1, fontSize: 21, lineHeight: 29, letterSpacing: -0.6, color: p.ink },
  seeAll: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  seeAllText: { fontSize: 12, lineHeight: 18, color: p.muted },
  sectionHint: { fontSize: 13, lineHeight: 19, color: p.muted },
  carousel: { marginHorizontal: -16 },
  sportList: { paddingHorizontal: 16, gap: 6 },
  sport: { gap: 4, alignItems: 'center' },
  sportCircle: {
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sportName: { fontSize: 12, lineHeight: 16, color: p.ink },
  cardList: { paddingHorizontal: 16, gap: 10 },
});
