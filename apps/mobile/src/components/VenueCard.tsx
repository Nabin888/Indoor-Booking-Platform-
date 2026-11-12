import React from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { money, type Venue } from '@kheldim/domain';
import { colors as c } from '@kheldim/design-tokens';
import { Badge, Button, Icon, Row, Text } from './ui';
import { useApp } from '../lib/state';
import { venueSource } from '../lib/images';
export const VenueCard = React.memo(function VenueCard({
  venue,
  compact = false,
}: {
  venue: Venue;
  compact?: boolean;
}) {
  const favorite = useApp((state) => state.favorites.includes(venue.id));
  const toggle = useApp((state) => state.toggleFavorite);
  const open = () => router.push(`/venue/${venue.id}`);
  return (
    <View
      style={{
        backgroundColor: c.white,
        borderWidth: compact ? 0 : 1,
        borderColor: '#E8EDE7',
        borderRadius: 13,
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
            loading="eager"
            source={venueSource(venue.id, venue.image)}
            style={{ width: '100%', height: compact ? 144 : 180, backgroundColor: '#D7E6DD' }}
            contentFit="cover"
            transition={150}
            accessibilityLabel={`${venue.name} venue photo`}
          />
        </Pressable>
        <View
          style={{
            position: 'absolute',
            top: 10,
            left: 10,
            backgroundColor: '#10251DC9',
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 16,
          }}
        >
          <Row style={{ gap: 3 }}>
            <Icon name="location-outline" size={11} color="white" />
            <Text style={{ color: c.white, fontSize: 10, lineHeight: 15 }}>
              {venue.distance ? `${venue.distance} km` : venue.location}
            </Text>
          </Row>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={favorite ? 'Remove favorite' : 'Save venue'}
          onPress={() => toggle(venue.id)}
          style={{
            position: 'absolute',
            right: 4,
            top: 2,
            minHeight: 44,
            width: 44,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon
            name={favorite ? 'heart' : 'heart-outline'}
            color={favorite ? c.lime : c.white}
            size={23}
          />
        </Pressable>
        <View
          style={{
            position: 'absolute',
            left: 10,
            bottom: 9,
            backgroundColor: '#10251DDD',
            borderRadius: 6,
            paddingHorizontal: 7,
            paddingVertical: 2,
          }}
        >
          <Text weight="medium" style={{ color: c.white, fontSize: 10, lineHeight: 16 }}>
            <Text style={{ color: c.lime, fontSize: 10 }}>★</Text> {venue.rating.toFixed(1)} (
            {venue.reviewCount})
          </Text>
        </View>
        {!compact && venue.featured && (
          <View style={{ position: 'absolute', right: 10, bottom: 10 }}>
            <Badge tone="lime">PREMIUM ARENA</Badge>
          </View>
        )}
      </View>
      <View style={{ padding: compact ? 8 : 13, gap: 7 }}>
        <Text
          weight="bold"
          numberOfLines={1}
          style={{ fontSize: compact ? 13 : 16, lineHeight: 21 }}
        >
          {venue.name}
        </Text>
        <Text style={{ color: c.muted, fontSize: 10, lineHeight: 16 }}>
          {venue.location}, {venue.city}
        </Text>
        <Row style={{ flexWrap: 'wrap', gap: 5 }}>
          {venue.amenities.slice(0, 3).map((a) => (
            <View
              key={a}
              style={{
                backgroundColor: '#F3F6F0',
                paddingHorizontal: 5,
                paddingVertical: 2,
                borderRadius: 4,
              }}
            >
              <Text style={{ fontSize: 9, lineHeight: 14, color: '#607052' }}>{a}</Text>
            </View>
          ))}
        </Row>
        <Row style={{ justifyContent: 'space-between', gap: 4 }}>
          <Text weight="bold" style={{ fontSize: compact ? 12 : 16 }}>
            {money(venue.startingPrice)}
            <Text style={{ color: c.muted, fontSize: 10 }}> / hr</Text>
          </Text>
          <Button
            title="Book Now"
            onPress={open}
            icon="arrow-forward"
            style={{ paddingHorizontal: 10, paddingVertical: 8, minHeight: 44 }}
          />
        </Row>
      </View>
    </View>
  );
});
