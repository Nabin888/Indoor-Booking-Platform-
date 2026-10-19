import { DEMO } from './gateway';
import kathmandu from '../../assets/venues/kathmandu.jpg';
import { playSpotAssets } from './playspot';
// Demo media is packaged for offline use. API mode always uses the venue's actual media URL.
const photos: Record<string, number> = {
  'kathmandu-arena': kathmandu,
  'royal-futsal': playSpotAssets.royal,
  'apex-badminton': playSpotAssets.apex,
  'velocity-cricket': playSpotAssets.velocity,
  'baneshwor-recreation': playSpotAssets.royal,
  'dhanyentari-futsal': playSpotAssets.royal,
  'the-court-hub': playSpotAssets.velocity,
};
export const venueSource = (id: string, uri: string) => (DEMO && photos[id] ? photos[id] : { uri });
