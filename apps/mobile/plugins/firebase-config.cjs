/* eslint-disable @typescript-eslint/no-require-imports -- Shared by Expo config and the Node CommonJS validator. */
const fs = require('node:fs');
const path = require('node:path');

// Client configuration is supplied by Firebase Console, never generated here.
const REQUIRED_EAS_PROJECT_ID = '1d0dc4a6-7938-4ab6-81ee-8bb30a9270b5';

function readClientConfig(appRoot, configuredPath, defaultName, platform, identifier) {
  const candidate = configuredPath || defaultName;
  const absolutePath = path.resolve(appRoot, candidate);
  if (!fs.existsSync(absolutePath)) {
    if (configuredPath)
      throw new Error(`The ${platform} Firebase configuration file does not exist.`);
    return { available: false };
  }
  const contents = fs.readFileSync(absolutePath, 'utf8');
  let projectId;
  if (platform === 'android') {
    let document;
    try {
      document = JSON.parse(contents);
    } catch {
      throw new Error(
        'google-services.json must be the valid JSON downloaded from Firebase Console.',
      );
    }
    const client = document.client?.find(
      (item) => item.client_info?.android_client_info?.package_name === identifier,
    );
    if (!client)
      throw new Error('google-services.json has no Android client matching expo.android.package.');
    if (
      !document.project_info?.project_id ||
      !document.project_info?.project_number ||
      !client.client_info?.mobilesdk_app_id ||
      !client.api_key?.some(
        (key) => typeof key.current_key === 'string' && key.current_key.length > 0,
      )
    ) {
      throw new Error(
        'google-services.json is missing required Firebase client fields. Download it again.',
      );
    }
    projectId = document.project_info.project_id;
  } else {
    if (!contents.includes('<plist')) {
      throw new Error(
        'GoogleService-Info.plist must be the XML plist downloaded from Firebase Console.',
      );
    }
    const value = (key) =>
      contents.match(new RegExp(`<key>\\s*${key}\\s*</key>\\s*<string>([^<]+)</string>`))?.[1];
    if (value('BUNDLE_ID') !== identifier) {
      throw new Error(
        'GoogleService-Info.plist BUNDLE_ID does not match expo.ios.bundleIdentifier.',
      );
    }
    if (!['PROJECT_ID', 'GCM_SENDER_ID', 'GOOGLE_APP_ID', 'API_KEY'].every(value)) {
      throw new Error(
        'GoogleService-Info.plist is missing required Firebase client fields. Download it again.',
      );
    }
    projectId = value('PROJECT_ID');
  }
  return { available: true, path: absolutePath, projectId };
}

function inspectFirebaseConfig(config, appRoot, env = process.env) {
  const enabled = env.EXPO_PUBLIC_FCM_ENABLED === 'true';
  const platform = env.FCM_BUILD_PLATFORM || env.EAS_BUILD_PLATFORM;
  if (platform && !['android', 'ios', 'all', 'web'].includes(platform)) {
    throw new Error('FCM_BUILD_PLATFORM must be android, ios, all, or web.');
  }
  // This monorepo keeps downloaded client files at the repository root. Retain
  // support for existing mobile-local files and EAS file-variable overrides.
  const defaultClientPath = (name) =>
    fs.existsSync(path.resolve(appRoot, name)) ? name : path.join('..', '..', name);
  const android = readClientConfig(
    appRoot,
    env.GOOGLE_SERVICES_JSON,
    defaultClientPath('google-services.json'),
    'android',
    config.android?.package,
  );
  const ios = readClientConfig(
    appRoot,
    env.GOOGLE_SERVICE_INFO_PLIST,
    defaultClientPath('GoogleService-Info.plist'),
    'ios',
    config.ios?.bundleIdentifier,
  );
  if (android.available && ios.available && android.projectId !== ios.projectId) {
    throw new Error(
      'Android and iOS Firebase configuration files must belong to the same Firebase project.',
    );
  }
  const missing = [];
  if (!android.available && (!platform || platform === 'all' || platform === 'android'))
    missing.push('google-services.json');
  if (!ios.available && (!platform || platform === 'all' || platform === 'ios'))
    missing.push('GoogleService-Info.plist');
  return { enabled, platform, android, ios, missing };
}

function mergePlugin(plugins, name, options) {
  const index = plugins.findIndex(
    (plugin) => (Array.isArray(plugin) ? plugin[0] : plugin) === name,
  );
  if (index === -1) return [...plugins, options ? [name, options] : name];
  return plugins.map((plugin, position) => {
    if (position !== index || !options) return plugin;
    return [name, { ...(Array.isArray(plugin) ? plugin[1] : {}), ...options }];
  });
}

function configureFirebase(config, appRoot, env = process.env) {
  const state = inspectFirebaseConfig(config, appRoot, env);
  // RNFB pods are autolinked even while push is opted out. Keep their required
  // linkage configured so a non-push native build can still install its pods.
  let plugins = [...(config.plugins || [])];
  const existingBuildProperties = plugins.find(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties',
  );
  plugins = mergePlugin(plugins, 'expo-build-properties', {
    ...(existingBuildProperties?.[1] || {}),
    // RNFB 26.4 defaults to Firebase SPM on current React Native. Its native
    // installer requires dynamic linkage; static linkage needs a separate opt-out.
    ios: { ...(existingBuildProperties?.[1]?.ios || {}), useFrameworks: 'dynamic' },
  });
  if (!state.enabled || state.platform === 'web') return { ...config, plugins };
  if (state.missing.length) {
    throw new Error(
      `FCM is enabled but ${state.missing.join(' and ')} is missing. Download genuine client configuration from Firebase Console, or set EXPO_PUBLIC_FCM_ENABLED=false. For a single-platform build set FCM_BUILD_PLATFORM=android or ios.`,
    );
  }
  plugins = mergePlugin(plugins, '@react-native-firebase/app');
  plugins = mergePlugin(plugins, '@react-native-firebase/messaging');
  plugins = mergePlugin(plugins, 'expo-notifications', {
    defaultChannel: 'kheldim-updates',
    enableBackgroundRemoteNotifications: true,
  });
  const ios = { ...config.ios };
  const android = { ...config.android };
  // Never add a path until its real file exists and matches the app identifier.
  if (state.android.available) android.googleServicesFile = state.android.path;
  if (state.ios.available) ios.googleServicesFile = state.ios.path;
  android.permissions = [
    ...new Set([...(android.permissions || []), 'android.permission.POST_NOTIFICATIONS']),
  ];
  ios.infoPlist = {
    ...ios.infoPlist,
    UIBackgroundModes: [
      ...new Set([...(ios.infoPlist?.UIBackgroundModes || []), 'remote-notification']),
    ],
  };
  // expo-notifications sets aps-environment via its native config plugin; actual
  // APNs entitlement/signing still requires the owner's Apple account.
  return { ...config, android, ios, plugins };
}

module.exports = { configureFirebase, inspectFirebaseConfig, REQUIRED_EAS_PROJECT_ID };
