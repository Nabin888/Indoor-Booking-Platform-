import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { money, type Venue } from '@kheldim/domain';
import { playSpot as p } from '@kheldim/design-tokens';
import { State, Icon } from '../../src/components/ui';
import { QuickBook } from '../../src/components/QuickBook';
import {
  PlaySpotIcon,
  PlaySpotText as Label,
  usePlaySpotScale,
} from '../../src/components/PlaySpotPrimitives';
import type { PlaySpotAsset } from '../../src/lib/playspot';
import { venueSource } from '../../src/lib/images';
import { gateway } from '../../src/lib/gateway';
import { useApp } from '../../src/lib/state';
const sportsRow: { id: string; title: string; icon: PlaySpotAsset }[] = [
  { id: 'futsal', title: 'Futsal', icon: 'futsal' },
  { id: 'badminton', title: 'Badminton', icon: 'racket' },
  { id: 'basketball', title: 'Basketball', icon: 'basketball' },
  { id: 'table-tennis', title: 'Table Tennis', icon: 'racket' },
  { id: 'cricket', title: 'Cricket', icon: 'cricket' },
  { id: 'all', title: 'More', icon: 'more' },
];
function Arena({ venue, scale, small = false }: { venue: Venue; scale: number; small?: boolean }) {
  const u = (n: number) => n * scale;
  const favorite = useApp((s) => s.favorites.includes(venue.id));
  const toggle = useApp((s) => s.toggleFavorite);
  const open = () => router.push(`/venue/${venue.id}`);
  return (
    <View
      testID={small ? `featured-${venue.id}` : `nearby-${venue.id}`}
      style={{
        width: u(small ? 266 : 580),
        borderWidth: u(1),
        borderColor: p.line,
        backgroundColor: p.white,
        borderRadius: u(small ? 12 : 16),
        overflow: 'hidden',
      }}
    >
      <View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`View ${venue.name}`}
          onPress={open}
        >
          <Image
            source={venueSource(venue.id, venue.image)}
            accessibilityLabel={`${venue.name} venue photo`}
            style={{ width: '100%', height: u(small ? 134 : 280) }}
            contentFit="cover"
          />
        </Pressable>
        {!small && (
          <View
            style={{
              position: 'absolute',
              left: u(14),
              top: u(14),
              padding: u(14),
              borderRadius: u(14),
              backgroundColor: p.ink,
            }}
          >
            <Label scale={scale} size={18} style={{ color: p.white }}>
              ⌖ {venue.distance} km
            </Label>
          </View>
        )}
        <View
          style={{
            position: 'absolute',
            left: u(small ? 8 : 14),
            bottom: u(small ? 8 : 10),
            paddingHorizontal: u(small ? 8 : 14),
            paddingVertical: u(small ? 6 : 14),
            borderRadius: u(small ? 8 : 14),
            backgroundColor: '#080F08D9',
          }}
        >
          <Label
            scale={scale}
            size={small ? 16 : 18}
            weight={small ? 'bold' : 'regular'}
            style={{ color: p.white }}
          >
            ★ {venue.rating.toFixed(1)} ({venue.reviewCount})
          </Label>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${favorite ? 'Unsave' : 'Save'} ${venue.name}`}
          hitSlop={5}
          onPress={() => toggle(venue.id)}
          style={{ position: 'absolute', top: u(10), right: u(12) }}
        >
          {favorite ? (
            <Icon name="heart" size={u(38)} color={p.lime} />
          ) : (
            <PlaySpotIcon name="favorite" size={38} scale={scale} />
          )}
        </Pressable>
      </View>
      <View style={{ padding: u(small ? 12 : 20), gap: u(small ? 8 : 12) }}>
        <Label scale={scale} size={small ? 15 : 25} weight="bold" numberOfLines={1}>
          {venue.name}
        </Label>
        <Label scale={scale} size={small ? 14 : 18} style={{ color: p.muted }} numberOfLines={1}>
          ⌖ {venue.location}, {venue.city}
        </Label>
        {!small && (
          <>
            <View style={{ flexDirection: 'row', gap: u(14) }}>
              {venue.amenities.slice(0, 3).map((a) => (
                <View
                  key={a}
                  style={{ padding: u(14), borderRadius: u(14), backgroundColor: p.surface }}
                >
                  <Label scale={scale} size={15}>
                    {a === 'Parking' ? 'P  Parking' : a}
                  </Label>
                </View>
              ))}
            </View>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Label scale={scale} size={26} weight="bold">
                {money(venue.startingPrice)} / hr
              </Label>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Book ${venue.name}`}
                onPress={open}
                style={{
                  width: u(202),
                  height: u(64),
                  borderRadius: u(14),
                  backgroundColor: p.lime,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Label scale={scale} size={26} weight="bold">
                  Book Now →
                </Label>
              </Pressable>
            </View>
          </>
        )}
      </View>
    </View>
  );
}
export default function Home() {
  const scale = usePlaySpotScale();
  const u = (n: number) => n * scale;
  const {
    data: venues = [],
    isPending,
    error,
    refetch,
  } = useQuery({ queryKey: ['venues'], queryFn: gateway.venues });
  const { data: sports = [] } = useQuery({ queryKey: ['sports'], queryFn: gateway.sports });
  const offline = useApp((s) => s.offline);
  const [sport, setSport] = useState('futsal');
  const nearby = [...venues].sort((a, b) => a.distance - b.distance).slice(0, 2);
  const featured = venues
    .filter((v) => v.featured)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 3);
  const explore = (sportId = 'all') => router.push({ pathname: '/explore', params: { sportId } });
  const heading = (title: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Label scale={scale} size={28} weight="bold">
        {title}
      </Label>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`See all ${title.toLowerCase()}`}
        hitSlop={7}
        onPress={() => explore()}
      >
        <Label scale={scale} size={18}>
          See All →
        </Label>
      </Pressable>
    </View>
  );
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: p.white }}>
      <ScrollView
        testID="playspot-home"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: u(36),
          paddingTop: u(16),
          paddingBottom: u(26),
          gap: u(26),
        }}
      >
        <View
          testID="playspot-header"
          style={{
            height: u(64),
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: u(14) }}>
            <View
              style={{
                width: u(64),
                height: u(64),
                borderRadius: u(100),
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: p.lime,
              }}
            >
              <PlaySpotIcon name="logo" size={32} scale={scale} />
            </View>
            <View style={{ gap: u(4) }}>
              <Label scale={scale} size={36} weight="bold">
                Play
                <Label scale={scale} size={36} weight="bold" style={{ color: p.lime }}>
                  Spot
                </Label>
              </Label>
              <Label scale={scale} size={9} weight="bold" style={{ color: p.muted }}>
                B O O K · P L A Y · E N J O Y
              </Label>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: u(14) }}>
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
                hitSlop={6}
                onPress={() => router.push(item.route)}
                style={{
                  width: u(64),
                  height: u(64),
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: u(100),
                  backgroundColor: p.surface,
                }}
              >
                <PlaySpotIcon name={item.name} size={32} scale={scale} />
              </Pressable>
            ))}
          </View>
        </View>
        <View
          testID="home-search"
          style={{ height: u(64), flexDirection: 'row', alignItems: 'center', gap: u(14) }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search venues"
            onPress={() => explore()}
            style={{
              flex: 1,
              height: u(62),
              borderRadius: u(14),
              borderWidth: u(1),
              borderColor: p.line,
              paddingHorizontal: u(14),
              flexDirection: 'row',
              alignItems: 'center',
              gap: u(10),
            }}
          >
            <PlaySpotIcon name="search" size={32} scale={scale} />
            <Label scale={scale} size={20} style={{ color: p.muted }}>
              Search location, venue or sport...
            </Label>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Filter courts"
            hitSlop={6}
            onPress={() => explore()}
            style={{ width: u(64), height: u(64), alignItems: 'center', justifyContent: 'center' }}
          >
            <PlaySpotIcon name="filter" size={32} scale={scale} />
          </Pressable>
        </View>
        <QuickBook sports={sports} venues={venues} sport={sport} onSport={setSport} />
        <View testID="home-sports" style={{ gap: u(16) }}>
          {heading('Sports')}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            {sportsRow.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`Find ${item.title} courts`}
                onPress={() => {
                  if (item.id !== 'all') setSport(item.id);
                  explore(item.id);
                }}
                style={{ width: u(116), gap: u(8), alignItems: 'center' }}
              >
                <View
                  style={{
                    width: u(88),
                    height: u(88),
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: u(100),
                    backgroundColor: sport === item.id ? p.lime : p.surface,
                  }}
                >
                  <PlaySpotIcon name={item.icon} size={56} scale={scale} />
                </View>
                <Label
                  scale={scale}
                  size={18}
                  weight={sport === item.id ? 'bold' : 'regular'}
                  numberOfLines={1}
                >
                  {item.title}
                </Label>
              </Pressable>
            ))}
          </View>
        </View>
        {isPending || error ? (
          <State loading={isPending} error={error} onRetry={() => void refetch()} />
        ) : (
          <>
            <View testID="home-nearby" style={{ gap: u(10) }}>
              {heading('Nearest Arenas')}
              <Label scale={scale} size={20} style={{ color: p.muted }}>
                Courts within 5 km from your location
              </Label>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginRight: -u(36) }}
                contentContainerStyle={{ gap: u(14), paddingRight: u(36) }}
              >
                {nearby.map((v) => (
                  <Arena key={v.id} venue={v} scale={scale} />
                ))}
              </ScrollView>
            </View>
            <View testID="home-featured" style={{ gap: u(16) }}>
              {heading('Featured Premium Arenas')}
              <View style={{ flexDirection: 'row', gap: u(14) }}>
                {featured.map((v) => (
                  <Arena key={v.id} venue={v} scale={scale} small />
                ))}
              </View>
            </View>
          </>
        )}
        {offline && (
          <Label scale={scale} size={20}>
            Offline · showing saved venues. Reconnect to book.
          </Label>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
