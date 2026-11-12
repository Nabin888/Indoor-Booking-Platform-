import React, { useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { playSpotHome as p } from '@kheldim/design-tokens';
import { State, Icon, Text, fontScaling } from '../../src/components/ui';
import { QuickBook } from '../../src/components/QuickBook';
import { HomeAnnouncements } from '../../src/components/HomeAnnouncements';
import { PlaySpotIcon } from '../../src/components/PlaySpotPrimitives';
import { HomeVenueCard } from '../../src/components/HomeVenueCard';
import { SportIcon } from '../../src/components/SportIcon';
import { VenueCard } from '../../src/components/VenueCard';
import { VenueFilterSheet } from '../../src/components/VenueFilterSheet';
import { gateway } from '../../src/lib/gateway';
import { useApp } from '../../src/lib/state';
import { hasHomeVenuePhoto } from '../../src/lib/images';
import {
  activeFilterCount,
  defaultFilters,
  matchingSports,
  searchVenues,
} from '../../src/lib/venue-search';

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
  const sportCircleSize = Math.min(screenWidth > 600 ? 64 : 44, sportWidth);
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
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(defaultFilters);
  const [filtering, setFiltering] = useState(false);
  const filterCount = activeFilterCount(filters);
  const searching = query.trim().length > 0 || filterCount > 0;
  const results = searching ? searchVenues(venues, sports, query, filters) : [];
  const sportMatches = filters.sportId === 'all' ? matchingSports(sports, query) : [];
  const clearSearch = () => {
    setQuery('');
    setFilters(defaultFilters);
  };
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
                <PlaySpotIcon name="logo" size={25} scale={1} />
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
                  hitSlop={4}
                  style={styles.headerButton}
                >
                  <PlaySpotIcon name={item.name} size={21} scale={1} />
                </Pressable>
              ))}
            </View>
          </View>

          <View testID="home-search" style={styles.searchRow}>
            <View style={styles.search}>
              <PlaySpotIcon name="search" size={22} scale={1} />
              <TextInput
                {...fontScaling}
                accessibilityLabel="Search venues"
                placeholder="Search location, venue or sport..."
                placeholderTextColor={p.muted}
                value={query}
                onChangeText={setQuery}
                returnKeyType="search"
                autoCorrect={false}
                autoCapitalize="none"
                style={[
                  styles.searchText,
                  styles.searchInput,
                  screenWidth < 375 && { fontSize: 13 },
                ]}
              />
              {query.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  onPress={() => setQuery('')}
                  hitSlop={8}
                >
                  <Icon name="close-circle" size={20} color={p.muted} />
                </Pressable>
              )}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                filterCount ? `Filter courts, ${filterCount} active` : 'Filter courts'
              }
              onPress={() => setFiltering(true)}
              style={[styles.filter, filterCount > 0 && styles.filterActive]}
            >
              <PlaySpotIcon name="filter" size={20} scale={1} />
              {filterCount > 0 && (
                <View style={styles.filterBadge}>
                  <Text weight="bold" style={styles.filterBadgeText}>
                    {filterCount}
                  </Text>
                </View>
              )}
            </Pressable>
          </View>
          <VenueFilterSheet
            visible={filtering}
            filters={filters}
            query={query}
            venues={venues}
            sports={sports}
            onApply={(next) => {
              setFilters(next);
              setFiltering(false);
            }}
            onClose={() => setFiltering(false)}
          />

          {searching ? (
            <View testID="home-search-results" style={styles.section}>
              <View style={styles.sectionHeading}>
                <Text weight="bold" style={styles.sectionTitle}>
                  {isPending
                    ? 'Searching…'
                    : `${results.length} ${results.length === 1 ? 'venue' : 'venues'} found`}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear search and filters"
                  onPress={clearSearch}
                  hitSlop={6}
                  style={styles.seeAll}
                >
                  <Text weight="medium" style={styles.seeAllText}>
                    Clear all
                  </Text>
                </Pressable>
              </View>
              {filterCount > 0 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Edit filters"
                  onPress={() => setFiltering(true)}
                  style={styles.filterSummary}
                >
                  <Icon name="options-outline" size={15} color={p.ink} />
                  <Text style={styles.filterSummaryText}>
                    {filterCount} {filterCount === 1 ? 'filter' : 'filters'} applied · Edit
                  </Text>
                </Pressable>
              )}
              {sportMatches.length > 0 && (
                <View style={styles.suggestions}>
                  {sportMatches.map((item) => (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Show only ${item.name} venues`}
                      onPress={() => {
                        setFilters((f) => ({ ...f, sportId: item.id }));
                        setQuery('');
                      }}
                      style={styles.suggestion}
                    >
                      <SportIcon sportId={item.id} size={18} />
                      <Text weight="medium" style={styles.suggestionText}>
                        All {item.name} venues
                      </Text>
                      <Icon name="arrow-forward" size={14} color={p.ink} />
                    </Pressable>
                  ))}
                </View>
              )}
              {isPending || error ? (
                <State loading={isPending} error={error} onRetry={() => void refetch()} />
              ) : results.length ? (
                <View style={{ gap: 12 }}>
                  {results.map((venue) => (
                    <VenueCard key={venue.id} venue={venue} />
                  ))}
                </View>
              ) : (
                <View style={styles.noResults}>
                  <Icon name="search-outline" size={30} color={p.muted} />
                  <Text weight="bold" style={styles.noResultsTitle}>
                    No venues found
                  </Text>
                  <Text style={styles.noResultsText}>
                    Try another location, venue name or sport
                    {filterCount ? ', or reset your filters.' : '.'}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={clearSearch}
                    style={styles.noResultsButton}
                  >
                    <Text weight="bold" style={styles.noResultsButtonText}>
                      Clear search
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>
          ) : (
            <>
              <HomeAnnouncements />
              <QuickBook sports={sports} venues={venues} sport={sport} onSport={setSport} wave />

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
                        // "More" opens every sport category; a sport opens its Book Court screen.
                        if (item.id === 'all') return explore();
                        setSport(item.id);
                        router.push({ pathname: '/sport/[id]', params: { id: item.id } });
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
                  <View style={{ gap: 0 }}>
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
            </>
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
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 36 },
  primary: { gap: 6 },
  header: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  brand: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: p.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandCopy: { flexShrink: 1, minWidth: 0, gap: 1 },
  brandName: { fontSize: 22, lineHeight: 27, letterSpacing: -0.9, color: p.ink },
  tagline: { fontSize: 6.5, lineHeight: 9, letterSpacing: 1.6, color: p.muted },
  headerActions: { flexDirection: 'row', gap: 6 },
  headerButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: p.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: p.line,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchText: { flex: 1, fontSize: 14, lineHeight: 20, color: p.muted },
  searchInput: {
    minWidth: 0,
    height: 42,
    color: p.ink,
    fontFamily: 'Inter_400Regular',
    // The bordered search box already shows focus; drop the browser's extra outline on web.
    // Chrome ignores the width while the style is "auto", so set both.
    outlineStyle: 'solid',
    outlineWidth: 0,
  },
  filter: {
    width: 44,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: p.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterActive: { borderColor: p.ink, backgroundColor: p.pale },
  filterBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: p.lime,
    borderWidth: 1.5,
    borderColor: p.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadgeText: { fontSize: 10, lineHeight: 13, color: p.ink },
  filterSummary: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: p.pale,
  },
  filterSummaryText: { fontSize: 12, lineHeight: 16, color: p.ink },
  suggestions: { gap: 8 },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: p.line,
  },
  suggestionText: { flex: 1, fontSize: 13, lineHeight: 18, color: p.ink },
  noResults: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 28,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: p.line,
  },
  noResultsTitle: { fontSize: 16, lineHeight: 22, color: p.ink },
  noResultsText: { fontSize: 13, lineHeight: 19, color: p.muted, textAlign: 'center' },
  noResultsButton: {
    marginTop: 6,
    minHeight: 40,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: p.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noResultsButtonText: { fontSize: 13, lineHeight: 18, color: p.ink },
  section: { gap: 4 },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: { flex: 1, fontSize: 20, lineHeight: 26, letterSpacing: -0.6, color: p.ink },
  seeAll: {
    minHeight: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  seeAllText: { fontSize: 12, lineHeight: 18, color: p.muted },
  sectionHint: { fontSize: 12, lineHeight: 17, color: p.muted },
  carousel: { marginHorizontal: -16 },
  sportList: { paddingHorizontal: 16, gap: 6 },
  sport: { gap: 3, alignItems: 'center' },
  sportCircle: {
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sportName: { fontSize: 12, lineHeight: 15, color: p.ink },
  cardList: { paddingHorizontal: 16, gap: 10 },
});
