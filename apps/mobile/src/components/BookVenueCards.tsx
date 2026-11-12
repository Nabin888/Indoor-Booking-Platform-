import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useQueries } from '@tanstack/react-query';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { dateAfter, money, type Slot, type Venue } from '@kheldim/domain';
import { colors as c, playSpotHome as p } from '@kheldim/design-tokens';
import { Icon, Text } from './ui';
import { gateway } from '../lib/gateway';
import { useApp } from '../lib/state';
import { venueSource } from '../lib/images';

export type TodayAvailability = { status: 'now' | 'today' | 'full'; next?: Slot };

/**
 * Today's earliest open slot per venue, from the same slot queries Quick Book uses.
 * With `sportId`, only that sport's courts count.
 */
export function useTodayAvailability(venues: Venue[], sportId?: string) {
  const date = dateAfter(0);
  const courts = venues.flatMap((venue) =>
    venue.courts
      .filter((court) => !sportId || court.sportId === sportId)
      .map((court) => ({ venue, court })),
  );
  const results = useQueries({
    queries: courts.map(({ venue, court }) => ({
      queryKey: ['slots', venue.id, court.id, date],
      queryFn: () => gateway.slots(venue.id, court.id, date),
      staleTime: 30000,
    })),
  });
  const availability: Record<string, TodayAvailability | undefined> = {};
  for (const venue of venues) {
    const own = courts.flatMap((entry, index) =>
      entry.venue.id === venue.id ? [results[index]] : [],
    );
    if (!own.length || own.some((result) => !result?.data)) continue;
    const next = own
      .flatMap((result) => result!.data!.filter((slot) => slot.available))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
    availability[venue.id] = !next
      ? { status: 'full' }
      : {
          // Slots start on the hour, so "now" means the next open slot starts within the hour.
          status: new Date(next.startsAt).getTime() - Date.now() <= 3600000 ? 'now' : 'today',
          next,
        };
  }
  return availability;
}

const statusLabel = { now: 'Available Now', today: 'Available Today', full: 'Fully Booked Today' };

function openVenue(venue: Venue, slot?: Slot) {
  router.push({
    pathname: '/venue/[id]',
    params: {
      id: venue.id,
      date: dateAfter(0),
      ...(slot ? { slotId: slot.id } : {}),
    },
  });
}

function amenityIcon(name: string) {
  const label = name.toLowerCase();
  if (label.includes('flood') || label.includes('light')) return 'bulb-outline';
  if (label.includes('caf')) return 'cafe-outline';
  if (label.includes('chang') || label.includes('locker')) return 'shirt-outline';
  if (label.includes('shower')) return 'water-outline';
  if (label.includes('turf')) return 'grid-outline';
  if (label.includes('equipment') || label.includes('rental')) return 'bag-handle-outline';
  return 'checkmark-circle-outline';
}

function Amenity({ name, compact = false }: { name: string; compact?: boolean }) {
  return (
    <View style={styles.amenity}>
      {name.toLowerCase().includes('parking') ? (
        <Text weight="bold" style={styles.parking}>
          P
        </Text>
      ) : (
        <Icon name={amenityIcon(name)} size={13} color={c.muted} />
      )}
      {!compact && (
        <Text weight="medium" numberOfLines={1} style={styles.amenityText}>
          {name}
        </Text>
      )}
    </View>
  );
}

function VenuePhoto({
  venue,
  height,
  children,
}: React.PropsWithChildren<{ venue: Venue; height: number }>) {
  const [failed, setFailed] = useState(false);
  const source = venueSource(venue.id, venue.image);
  const missing = typeof source !== 'number' && !source.uri?.trim();
  return (
    <View style={{ height, backgroundColor: '#1B2420' }}>
      {missing || failed ? (
        <View style={styles.photoMissing}>
          <Icon name="image-outline" size={28} color="#FFFFFF99" />
        </View>
      ) : (
        <Image
          loading="eager"
          source={source}
          accessibilityLabel={`${venue.name} venue photo`}
          contentFit="cover"
          onError={() => setFailed(true)}
          style={StyleSheet.absoluteFill}
        />
      )}
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={`shade-${venue.id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.35" stopColor="#000" stopOpacity="0" />
            <Stop offset="1" stopColor="#000" stopOpacity="0.82" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#shade-${venue.id})`} />
      </Svg>
      {children}
    </View>
  );
}

function StatusPill({ label }: { label: string }) {
  return (
    <View style={styles.status}>
      <View style={styles.statusDot} />
      <Text weight="bold" style={styles.statusText}>
        {label}
      </Text>
    </View>
  );
}

function PhotoTitle({ venue }: { venue: Venue }) {
  return (
    <View style={styles.photoTitle}>
      <Text weight="bold" numberOfLines={1} style={styles.photoName}>
        {venue.name}
      </Text>
      <View style={styles.photoLocation}>
        <Icon name="location-outline" size={14} color={c.white} />
        <Text numberOfLines={1} style={styles.photoLocationText}>
          {venue.location}, {venue.city}
          {venue.distance > 0 ? ` • ${venue.distance} km` : ''}
        </Text>
      </View>
    </View>
  );
}

export function NearbyPlayCard({
  venue,
  availability,
  width,
}: {
  venue: Venue;
  availability?: TodayAvailability;
  width: number;
}) {
  const extra = venue.amenities.length - 2;
  return (
    <View testID={`instant-${venue.id}`} style={[styles.nearby, { width }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`View ${venue.name}`}
        onPress={() => openVenue(venue, availability?.next)}
      >
        <VenuePhoto venue={venue} height={width * 0.6}>
          {availability && (
            <View style={styles.topLeft}>
              <StatusPill label={statusLabel[availability.status]} />
            </View>
          )}
          <View style={[styles.topRight, styles.ratingPill]}>
            <Icon name="star" size={11} color="#F5A400" />
            <Text weight="bold" style={styles.ratingPillText}>
              {venue.rating.toFixed(1)}{' '}
              <Text style={styles.ratingPillCount}>({venue.reviewCount})</Text>
            </Text>
          </View>
          <PhotoTitle venue={venue} />
        </VenuePhoto>
      </Pressable>
      <View style={styles.nearbyBody}>
        <View style={styles.amenities}>
          {venue.amenities.slice(0, 2).map((amenity) => (
            <Amenity key={amenity} name={amenity} />
          ))}
          {extra > 0 && (
            <View style={styles.amenity}>
              <Text weight="bold" style={styles.amenityText}>
                +{extra}
              </Text>
            </View>
          )}
        </View>
        <View style={styles.priceRow}>
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.from}>Starts from</Text>
            <Text weight="bold" style={styles.price}>
              {money(venue.startingPrice)}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Book ${venue.name} now`}
            disabled={availability?.status === 'full'}
            onPress={() => openVenue(venue, availability?.next)}
            style={[styles.instantBook, availability?.status === 'full' && { opacity: 0.45 }]}
          >
            <Icon name="flash" size={14} color={p.ink} />
            <Text weight="bold" style={styles.buttonText}>
              Book Now
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function FeaturedArenaCard({
  venue,
  availability,
}: {
  venue: Venue;
  availability?: TodayAvailability;
}) {
  const favorite = useApp((s) => s.favorites.includes(venue.id));
  const toggle = useApp((s) => s.toggleFavorite);
  return (
    <View testID={`featured-${venue.id}`} style={styles.featured}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`View ${venue.name}`}
        onPress={() => openVenue(venue)}
      >
        <VenuePhoto venue={venue} height={180}>
          <View style={styles.topLeft}>
            <StatusPill
              label={
                availability && availability.status !== 'full'
                  ? statusLabel[availability.status]
                  : 'Featured Premium'
              }
            />
          </View>
          <PhotoTitle venue={venue} />
        </VenuePhoto>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${favorite ? 'Unsave' : 'Save'} ${venue.name}`}
        accessibilityState={{ selected: favorite }}
        onPress={() => toggle(venue.id)}
        style={styles.heart}
      >
        <Icon
          name={favorite ? 'heart' : 'heart-outline'}
          size={22}
          color={favorite ? p.lime : c.white}
        />
      </Pressable>
      <View style={styles.featuredBody}>
        <View style={styles.featuredMeta}>
          <View style={styles.amenityLine}>
            {venue.amenities.slice(0, 3).map((amenity) => (
              <Amenity key={amenity} name={amenity} />
            ))}
          </View>
          <View style={styles.rating}>
            <Icon name="star" size={13} color="#E8890C" />
            <Text weight="bold" style={styles.ratingText}>
              {venue.rating.toFixed(1)}
            </Text>
            <Text style={styles.ratingCount}>({venue.reviewCount})</Text>
          </View>
        </View>
        <View style={styles.priceRow}>
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.from}>Starts from</Text>
            <Text weight="bold" style={styles.price}>
              {money(venue.startingPrice)} <Text style={styles.perHour}>/hr</Text>
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`View slots at ${venue.name}`}
            onPress={() => openVenue(venue)}
            style={styles.viewSlots}
          >
            <Text weight="bold" style={styles.buttonText}>
              View Slots
            </Text>
            <Icon name="arrow-forward" size={15} color={p.ink} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  nearby: {
    borderRadius: 16,
    backgroundColor: c.white,
    borderWidth: 1,
    borderColor: p.line,
    overflow: 'hidden',
  },
  photoMissing: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  topLeft: { position: 'absolute', top: 10, left: 10 },
  topRight: { position: 'absolute', top: 10, right: 10 },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(11,12,19,0.72)',
  },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#3DDC6A' },
  statusText: { fontSize: 11, lineHeight: 15, color: c.white },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(11,12,19,0.72)',
  },
  ratingPillText: { fontSize: 11, lineHeight: 15, color: c.white },
  ratingPillCount: { fontSize: 10, lineHeight: 15, color: '#FFFFFFB3' },
  photoTitle: { position: 'absolute', left: 12, right: 12, bottom: 10, gap: 2 },
  photoName: { fontSize: 17, lineHeight: 22, letterSpacing: -0.4, color: c.white },
  photoLocation: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  photoLocationText: { flexShrink: 1, fontSize: 12, lineHeight: 16, color: '#FFFFFFE6' },
  nearbyBody: { padding: 12, gap: 12 },
  amenities: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  // One line that clips at the edge, as in the Featured Arenas design.
  amenityLine: { flex: 1, flexDirection: 'row', gap: 6, overflow: 'hidden' },
  amenity: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: 130,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: p.line,
    backgroundColor: '#F7F8F5',
  },
  parking: { fontSize: 12, lineHeight: 14, color: c.muted },
  amenityText: { flexShrink: 1, fontSize: 11, lineHeight: 14, color: '#475569' },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  from: { fontSize: 11, lineHeight: 15, color: c.muted },
  price: { fontSize: 17, lineHeight: 22, letterSpacing: -0.3, color: p.ink },
  perHour: { fontSize: 12, lineHeight: 22, letterSpacing: 0, color: c.muted },
  instantBook: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: p.lime,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  buttonText: { fontSize: 14, lineHeight: 19, color: p.ink },
  featured: {
    borderRadius: 16,
    backgroundColor: c.white,
    borderWidth: 1,
    borderColor: p.line,
    overflow: 'hidden',
  },
  heart: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featuredBody: { padding: 14, gap: 14 },
  featuredMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  ratingText: { fontSize: 13, lineHeight: 17, color: p.ink },
  ratingCount: { fontSize: 11, lineHeight: 17, color: c.muted },
  viewSlots: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: p.lime,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
