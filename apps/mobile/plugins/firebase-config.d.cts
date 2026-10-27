import type { ExpoConfig } from 'expo/config';

type FirebaseClientFile = {
  available: boolean;
  path?: string;
  projectId?: string;
};
type FirebaseConfigState = {
  enabled: boolean;
  platform?: string;
  android: FirebaseClientFile;
  ios: FirebaseClientFile;
  missing: string[];
};

export function configureFirebase(
  config: ExpoConfig,
  appRoot: string,
  env?: Record<string, string | undefined>,
): ExpoConfig;
export function inspectFirebaseConfig(
  config: ExpoConfig,
  appRoot: string,
  env?: Record<string, string | undefined>,
): FirebaseConfigState;
export const REQUIRED_EAS_PROJECT_ID: string;
