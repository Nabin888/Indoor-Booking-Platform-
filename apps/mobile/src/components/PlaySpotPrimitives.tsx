import React from 'react';
import { Platform, useWindowDimensions, type TextProps } from 'react-native';
import { Image } from 'expo-image';
import { playSpot as p } from '@kheldim/design-tokens';
import { Text } from './ui';
import { playSpotAssets, type PlaySpotAsset } from '../lib/playspot';
export function usePlaySpotScale() {
  const { width } = useWindowDimensions();
  return (Platform.OS === 'web' ? Math.min(width, 390) : width) / 900;
}
export function PlaySpotIcon({
  name,
  size,
  scale,
}: {
  name: PlaySpotAsset;
  size: number;
  scale: number;
}) {
  return (
    <Image
      loading="eager"
      testID={`playspot-icon-${name}`}
      source={playSpotAssets[name]}
      contentFit="contain"
      style={{ width: size * scale, height: size * scale }}
    />
  );
}
export function PlaySpotText({
  size = 20,
  scale,
  style,
  ...props
}: TextProps & {
  size?: number;
  scale: number;
  weight?: 'regular' | 'medium' | 'bold';
}) {
  return (
    <Text
      {...props}
      style={[{ fontSize: size * scale, lineHeight: size * 1.25 * scale, color: p.ink }, style]}
    />
  );
}
