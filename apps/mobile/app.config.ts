import type { ExpoConfig, ConfigContext } from 'expo/config';
import path from 'node:path';
import { configureFirebase } from './plugins/firebase-config.cjs';

export default ({ config }: ConfigContext): ExpoConfig => {
  const profile = process.env.EAS_BUILD_PROFILE;
  if (profile === 'production' || profile === 'preview') {
    const url = process.env.EXPO_PUBLIC_API_URL;
    if (!url || !url.startsWith('https://'))
      throw new Error(
        'Set EXPO_PUBLIC_API_URL to your HTTPS staging/production API before distribution builds.',
      );
    if (process.env.EXPO_PUBLIC_DEMO_MODE !== 'false')
      throw new Error('Distribution builds require EXPO_PUBLIC_DEMO_MODE=false.');
  }
  return configureFirebase(
    { ...config, name: 'Kheldim', slug: 'kheldim-platform' },
    path.resolve(__dirname),
  );
};
