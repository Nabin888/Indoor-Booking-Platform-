const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const {
  inspectFirebaseConfig,
  REQUIRED_EAS_PROJECT_ID,
} = require('../apps/mobile/plugins/firebase-config.cjs');

const appRoot = path.resolve(__dirname, '../apps/mobile');
const args = process.argv.slice(2);
const platformIndex = args.indexOf('--platform');
const platform = platformIndex >= 0 ? args[platformIndex + 1] : undefined;
if (platformIndex >= 0 && !['android', 'ios', 'all', 'web'].includes(platform)) {
  console.error('Use --platform android, ios, all, or web.');
  process.exit(1);
}
try {
  // Mirror local public Expo env loading without printing any values or keys.
  let env = {};
  for (const name of ['.env', '.env.local']) {
    const file = path.join(appRoot, name);
    if (fs.existsSync(file)) env = { ...env, ...parseEnv(fs.readFileSync(file, 'utf8')) };
  }
  env = { ...env, ...process.env, ...(platform ? { FCM_BUILD_PLATFORM: platform } : {}) };
  const config = JSON.parse(fs.readFileSync(path.join(appRoot, 'app.json'), 'utf8')).expo;
  if (config.extra?.eas?.projectId !== REQUIRED_EAS_PROJECT_ID) {
    throw new Error(
      'The mobile EAS project ID differs from the project approved for this integration.',
    );
  }
  const state = inspectFirebaseConfig(config, appRoot, env);
  console.log(`Android application ID: ${config.android.package}`);
  console.log(`iOS bundle identifier: ${config.ios.bundleIdentifier}`);
  console.log(`EAS project ID: ${config.extra.eas.projectId}`);
  console.log(`FCM opt-in: ${state.enabled ? 'enabled' : 'disabled'}`);
  console.log(
    `Android Firebase client file: ${state.android.available ? 'present; client fields and package checked' : 'missing'}`,
  );
  console.log(
    `iOS Firebase client file: ${state.ios.available ? 'present; client fields and bundle checked' : 'missing'}`,
  );
  if (state.missing.length) {
    console.log(
      `Manual setup required: download ${state.missing.join(' and ')} from Firebase Console.`,
    );
    if (state.enabled || args.includes('--strict')) process.exitCode = 1;
  }
  console.log(
    'This validates local configuration only; it does not prove credential authenticity, provisioning, or push delivery.',
  );
} catch (error) {
  console.error(
    error instanceof Error ? error.message : 'Firebase configuration validation failed.',
  );
  process.exitCode = 1;
}
