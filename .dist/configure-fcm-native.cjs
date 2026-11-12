const fs = require('node:fs');
const path = require('node:path');
const plugin = path.resolve('apps/mobile/node_modules/@react-native-firebase/app/plugin/build/android');
const { applyPlugin } = require(path.join(plugin, 'applyPlugin.js'));
const { setBuildscriptDependency } = require(path.join(plugin, 'buildscriptDependency.js'));
const project = 'apps/mobile/android/build.gradle';
const app = 'apps/mobile/android/app/build.gradle';
const manifest = 'apps/mobile/android/app/src/main/AndroidManifest.xml';
fs.writeFileSync(project, setBuildscriptDependency(fs.readFileSync(project, 'utf8')));
fs.writeFileSync(app, applyPlugin(fs.readFileSync(app, 'utf8')));
let xml = fs.readFileSync(manifest, 'utf8');
if (!xml.includes('android.permission.POST_NOTIFICATIONS')) {
  xml = xml.replace(/(<manifest[^>]*>)/, '$1\n  <uses-permission android:name="android.permission.POST_NOTIFICATIONS"/>');
}
if (!xml.includes('com.google.firebase.messaging.default_notification_channel_id')) {
  xml = xml.replace(/(<application[^>]*>)/, '$1\n    <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="kheldim-updates"/>');
}
fs.writeFileSync(manifest, xml);
fs.copyFileSync('google-services.json', 'apps/mobile/android/app/google-services.json');
console.log('Applied RNFB Gradle settings, Android notification permission/default channel and native client-file copy.');
const backup = JSON.parse(fs.readFileSync('.dist/fcm-native-backup.json', 'utf8')).path;
for (const f of ['app/src/main/java/com/kheldim/app/MainActivity.kt', 'app/src/main/java/com/kheldim/app/MainApplication.kt', 'settings.gradle', 'gradle.properties']) {
  if (!fs.readFileSync(path.join(backup, f)).equals(fs.readFileSync(path.join('apps/mobile/android', f)))) throw new Error('Unexpected native change: ' + f);
}
console.log('Existing Kotlin sources, native settings and Gradle properties match the backup.');
for (const [source, target] of [
  ['../google-services (1).json', 'google-services.json'],
  ['../GoogleService-Info (1).plist', 'GoogleService-Info.plist'],
  ['google-services.json', 'apps/mobile/android/app/google-services.json'],
]) {
  if (!fs.readFileSync(source).equals(fs.readFileSync(target))) throw new Error('Client-file bytes changed');
}
console.log('All client-file copies are byte-identical to the supplied files.');
