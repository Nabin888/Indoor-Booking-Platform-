import React from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import futsal from '../../assets/sports/futsal.png';
import badminton from '../../assets/sports/badminton.png';
import basketball from '../../assets/sports/basketball.png';
import tableTennis from '../../assets/sports/table-tennis.png';
import cricket from '../../assets/sports/cricket.png';
import snooker from '../../assets/sports/snooker.png';

const artwork = {
  futsal,
  badminton,
  basketball,
  'table-tennis': tableTennis,
  cricket,
  snooker,
} as const;

export const SPORT_ICON_SCALE = 1.2;

// Visible bounds measured from the supplied 500 × 500 transparent PNG.
const basketballFrame = { canvasSize: 500, x: 125, y: 86, width: 366, height: 371 };

// Keep legacy sport glyphs consistent in the shared Icon component as well.
export const sportGlyphs: Readonly<Record<string, string | undefined>> = {
  football: 'futsal',
  'football-outline': 'futsal',
  basketball: 'basketball',
  'basketball-outline': 'basketball',
  'baseball-outline': 'cricket',
  'tennisball-outline': 'badminton',
};

export function SportIcon({
  sportId,
  size = 22,
  fallbackIcon = 'apps-outline',
}: {
  sportId: string;
  size?: number;
  fallbackIcon?: string;
}) {
  const iconSize = size * SPORT_ICON_SCALE;
  const source = Object.hasOwn(artwork, sportId)
    ? artwork[sportId as keyof typeof artwork]
    : undefined;
  if (!source)
    return (
      <Ionicons
        name={fallbackIcon as React.ComponentProps<typeof Ionicons>['name']}
        size={iconSize}
      />
    );
  // Center the visible ball within the supplied PNG's transparent canvas.
  if (sportId === 'basketball') {
    const frame = basketballFrame;
    const factor = iconSize / Math.max(frame.width, frame.height);
    return (
      <View
        testID="sport-icon-basketball"
        accessible={false}
        style={{ width: iconSize, height: iconSize, overflow: 'hidden' }}
      >
        <Image
          loading="eager"
          source={source}
          contentFit="fill"
          accessible={false}
          style={{
            position: 'absolute',
            width: frame.canvasSize * factor,
            height: frame.canvasSize * factor,
            left: (iconSize - frame.width * factor) / 2 - frame.x * factor,
            top: (iconSize - frame.height * factor) / 2 - frame.y * factor,
          }}
        />
      </View>
    );
  }
  return (
    <Image
      testID={`sport-icon-${sportId}`}
      source={source}
      contentFit="contain"
      contentPosition="center"
      loading="eager"
      accessible={false}
      style={{ width: iconSize, height: iconSize }}
    />
  );
}
