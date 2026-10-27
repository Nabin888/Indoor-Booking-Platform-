import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { money } from '@kheldim/domain';
import { colors as c } from '@kheldim/design-tokens';
import { Page, Input, Row, Text, Heading, State, Icon, s } from '../../src/components/ui';
import { VenueCard } from '../../src/components/VenueCard';
import { SportIcon } from '../../src/components/SportIcon';
import { gateway } from '../../src/lib/gateway';
export default function Explore() {
  const params = useLocalSearchParams<{ sportId?: string }>();
  const {
    data = [],
    isPending,
    error,
    refetch,
  } = useQuery({ queryKey: ['venues'], queryFn: gateway.venues });
  const { data: sports = [] } = useQuery({ queryKey: ['sports'], queryFn: gateway.sports });
  const [q, setQ] = useState('');
  const [sport, setSport] = useState(params.sportId ?? 'all');
  useEffect(() => {
    setSport(params.sportId ?? 'all');
  }, [params.sportId]);
  const [sort, setSort] = useState<'recommended' | 'price' | 'rating'>('recommended');
  const filtered = useMemo(
    () =>
      data
        .filter(
          (v) =>
            (sport === 'all' || v.courts.some((court) => court.sportId === sport)) &&
            `${v.name} ${v.location} ${v.city}`.toLowerCase().includes(q.toLowerCase()),
        )
        .sort((a, b) =>
          sort === 'price'
            ? a.startingPrice - b.startingPrice
            : sort === 'rating'
              ? b.rating - a.rating
              : Number(b.featured) - Number(a.featured),
        ),
    [data, q, sport, sort],
  );
  const header = (
    <View style={{ gap: 18 }}>
      <Input
        placeholder="Search venues or neighborhoods"
        value={q}
        onChangeText={setQ}
        accessibilityLabel="Search venues"
        autoCorrect={false}
      />
      <Heading title="All Sports Categories" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {sports.map((item) => {
          const related = data.filter((v) => v.courts.some((court) => court.sportId === item.id));
          const starting = related.length ? Math.min(...related.map((v) => v.startingPrice)) : 0;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`Browse ${item.name}`}
              accessibilityState={{ selected: sport === item.id }}
              onPress={() => setSport(item.id)}
              style={{
                width: '48%',
                flexGrow: 1,
                padding: 13,
                borderRadius: 12,
                backgroundColor: c.white,
                borderWidth: 1,
                borderColor: sport === item.id ? c.lime : c.border,
                gap: 8,
              }}
            >
              <Row style={{ gap: 8 }}>
                <View
                  style={{
                    backgroundColor: sport === item.id ? c.lime : c.limePale,
                    padding: 7,
                    borderRadius: 8,
                  }}
                >
                  <SportIcon sportId={item.id} fallbackIcon={item.icon} size={21} />
                </View>
                <Text weight="bold" style={{ fontSize: 12, flex: 1 }}>
                  {item.name}
                </Text>
              </Row>
              <Text style={{ fontSize: 10, color: c.muted }}>
                {related.length} {related.length === 1 ? 'arena' : 'arenas'} · Kathmandu Valley
              </Text>
              <Text weight="bold" style={{ fontSize: 12 }}>
                {starting ? `${money(starting)} / hr` : 'Courts coming soon'}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8 }}
      >
        {[{ id: 'all', name: 'All sports', icon: 'apps-outline' }, ...sports].map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            accessibilityState={{ selected: sport === item.id }}
            onPress={() => setSport(item.id)}
            style={[s.pill, { backgroundColor: sport === item.id ? c.lime : c.white }]}
          >
            <Row style={{ gap: 6 }}>
              {item.id === 'all' ? (
                <Icon name={item.icon} size={17} />
              ) : (
                <SportIcon sportId={item.id} fallbackIcon={item.icon} size={17} />
              )}
              <Text weight="medium" style={{ fontSize: 12 }}>
                {item.name}
              </Text>
            </Row>
          </Pressable>
        ))}
      </ScrollView>
      <Row style={{ flexWrap: 'wrap', gap: 8 }}>
        {(['recommended', 'price', 'rating'] as const).map((item) => (
          <Pressable
            key={item}
            onPress={() => setSort(item)}
            accessibilityRole="button"
            accessibilityState={{ selected: sort === item }}
            style={{
              minHeight: 44,
              justifyContent: 'center',
              paddingHorizontal: 12,
              borderRadius: 8,
              backgroundColor: sort === item ? c.bluePale : c.white,
            }}
          >
            <Text style={{ fontSize: 12, color: sort === item ? c.greenDark : c.muted }}>
              {item === 'price' ? 'Lowest price' : item === 'rating' ? 'Top rated' : 'Recommended'}
            </Text>
          </Pressable>
        ))}
      </Row>
      <Heading
        title={
          sport === 'all'
            ? 'Featured Premium Arenas'
            : `${sports.find((s) => s.id === sport)?.name ?? 'Sports'} Arenas`
        }
      />
    </View>
  );
  return (
    <Page title="All Sports" scroll={false}>
      <FlatList
        data={isPending || error ? [] : filtered}
        keyExtractor={(venue) => venue.id}
        renderItem={({ item }) => <VenueCard venue={item} />}
        ListHeaderComponent={header}
        ListEmptyComponent={
          isPending || error ? (
            <State loading={isPending} error={error} onRetry={() => void refetch()} />
          ) : (
            <State empty="No courts match your search. Try another sport or neighborhood." />
          )
        }
        contentContainerStyle={s.content}
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={5}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />
    </Page>
  );
}
