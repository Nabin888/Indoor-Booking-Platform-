import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { money, type Venue } from '@kheldim/domain';
import { playSpotHome as p } from '@kheldim/design-tokens';
import { Icon, Text } from './ui';
import { useApp } from '../lib/state';
import { homeVenueSource } from '../lib/images';

function AmenityIcon({ name }: { name: string }) {
  const label = name.toLowerCase();
  if (label.includes('parking'))
    return (
      <Text weight="bold" style={styles.parkingIcon}>
        P
      </Text>
    );
  const icon = label.includes('caf')
    ? 'cafe-outline'
    : label.includes('chang')
      ? 'shirt-outline'
      : label.includes('shower')
        ? 'water-outline'
        : 'fitness-outline';
  return <Icon name={icon} size={16} color={p.ink} />;
}

export function HomeVenueCard({
  venue,
  width,
  photoHeight,
}: {
  venue: Venue;
  width: number;
  photoHeight?: number;
}) {
  const favorite = useApp((s) => s.favorites.includes(venue.id));
  const toggle = useApp((s) => s.toggleFavorite);
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  const source = homeVenueSource(venue.id, venue.image);
  const missingPhoto = typeof source !== 'number' && !source.uri?.trim();
  const height = photoHeight ?? width * (300 / 578);
  const narrow = width < 240;
  const open = () => router.push(`/venue/${venue.id}`);

  return (
    <View testID={`nearby-${venue.id}`} style={[styles.card, { width }]}>
      <View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`View ${venue.name}`}
          onPress={open}
        >
          {missingPhoto || failedPhoto === venue.image ? (
            <View
              testID={`photo-unavailable-${venue.id}`}
              style={[styles.photoPlaceholder, { height }]}
            >
              <Icon name="image-outline" size={28} color={p.muted} />
              <Text style={styles.placeholderText}>Photo unavailable</Text>
            </View>
          ) : (
            <Image
              loading="eager"
              source={source}
              accessibilityLabel={`${venue.name} venue photo`}
              style={{ width: '100%', height, backgroundColor: p.surface }}
              contentFit="cover"
              onError={() => setFailedPhoto(venue.image)}
            />
          )}
        </Pressable>
        <View style={[styles.photoBadge, styles.distance]}>
          <Icon name="location" size={15} color={p.white} />
          <Text style={styles.photoText}>
            {venue.distance > 0 ? `${venue.distance} km` : 'Nearby'}
          </Text>
        </View>
        <View style={[styles.photoBadge, styles.rating]}>
          <Icon name="star" size={17} color={p.lime} />
          <Text weight="bold" style={styles.photoText}>
            {venue.rating.toFixed(1)} <Text style={styles.photoText}>({venue.reviewCount})</Text>
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${favorite ? 'Unsave' : 'Save'} ${venue.name}`}
          accessibilityState={{ selected: favorite }}
          onPress={() => toggle(venue.id)}
          style={styles.favorite}
        >
          <Icon
            name={favorite ? 'heart' : 'heart-outline'}
            size={25}
            color={favorite ? p.lime : p.white}
          />
        </Pressable>
      </View>
      <View style={styles.body}>
        <Text weight="bold" style={styles.name}>
          {venue.name}
        </Text>
        <View style={styles.location}>
          <Icon name="location-outline" size={14} color={p.ink} />
          <Text style={styles.locationText}>
            {venue.location}, {venue.city}
          </Text>
        </View>
        <View style={styles.amenities}>
          {venue.amenities.slice(0, 3).map((amenity) => (
            <View key={amenity} style={styles.amenity}>
              <AmenityIcon name={amenity} />
              <Text style={styles.amenityText}>{amenity}</Text>
            </View>
          ))}
        </View>
        <View style={styles.bookingRow}>
          <Text
            testID={`court-price-${venue.id}`}
            weight="bold"
            style={[styles.price, narrow && { fontSize: 15 }]}
          >
            {money(venue.startingPrice)} <Text style={styles.hour}>/hr</Text>
          </Text>
          <Pressable
            testID={`court-book-${venue.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Book ${venue.name}`}
            onPress={open}
            style={[styles.book, narrow && { paddingHorizontal: 7 }]}
          >
            <Text weight="bold" style={[styles.bookText, narrow && { fontSize: 12 }]}>
              Book Now
            </Text>
            <Icon name="arrow-forward" size={16} color={p.ink} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: p.line,
    backgroundColor: p.white,
    borderRadius: 12,
    overflow: 'hidden',
  },
  photoPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: p.surface,
  },
  placeholderText: { fontSize: 12, lineHeight: 18, color: p.muted },
  photoBadge: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#071108D9',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 5,
  },
  distance: { top: 7, left: 7 },
  rating: { bottom: 6, left: 7 },
  photoText: { fontSize: 12, lineHeight: 17, color: p.white },
  favorite: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, paddingHorizontal: 8, paddingVertical: 6, gap: 4 },
  name: { fontSize: 15, lineHeight: 19, letterSpacing: -0.4, color: p.ink },
  location: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  locationText: { flex: 1, fontSize: 11, lineHeight: 16, color: p.muted },
  amenities: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 0,
  },
  amenity: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' },
  parkingIcon: { fontSize: 15, lineHeight: 16, color: p.ink },
  amenityText: { flexShrink: 1, fontSize: 10, lineHeight: 16, color: p.ink },
  bookingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 5,
    marginTop: 'auto',
    paddingTop: 2,
  },
  price: { flexShrink: 1, fontSize: 17, lineHeight: 21, letterSpacing: -0.5, color: p.ink },
  hour: { fontSize: 12, lineHeight: 23, letterSpacing: 0, color: p.ink },
  book: {
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: p.lime,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  bookText: { fontSize: 13, lineHeight: 19, color: p.ink },
});
