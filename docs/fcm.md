# Keldim native FCM setup and verification

## Status and existing architecture

This repository uses npm workspaces, Expo SDK 57, React Native 0.86, Expo Router,
EAS development builds, and a local native eSewa Expo module. A generated Android
directory exists locally and is ignored by Git. There is currently no local iOS
directory. NestJS uses Prisma/PostgreSQL, JWT sessions, and BullMQ/Redis booking
reminders. Push extends that architecture; it does not replace authentication,
the API client, booking/payment verification, or the database.

Remote delivery is **not verified**. The replacement Android and iOS downloads
were validated against the existing identifiers and copied byte-for-byte to the
repository root. Both identify Firebase project **`go-futsal-b5618`**, with matching
sender/project numbers. The mobile local configuration and EAS development
profile now opt into FCM. Server Admin credentials, APNs credentials, signing and
physical-device tests remain pending; the server sender stays disabled until
explicitly configured.

## Changed files and installed dependencies

FCM-specific changes (pre-existing homepage/payment changes were retained):

- `apps/mobile/package.json`, `backend/api/package.json`, `package-lock.json`:
  install `@react-native-firebase/app` and `messaging` **26.4.0**,
  `expo-notifications` **~57.0.24**, `expo-build-properties` **~57.0.22**,
  and server-only `firebase-admin` **^14.5.0**.
- `apps/mobile/app.json`: approved mobile EAS project ID correction and slug
  alignment with that existing remote EAS project (`kheldim-platform`).
- `apps/mobile/app.config.ts`, `apps/mobile/plugins/firebase-config.cjs`,
  `apps/mobile/plugins/firebase-config.d.cts`: merge and validate native configuration.
- `apps/mobile/index.js`, `apps/mobile/firebase.json`: early background entry and
  native opt-in/foreground-display defaults.
- `apps/mobile/src/notifications/`: `background.ts`, `background.web.ts`,
  `firebase.ts`, `local.ts`, `service.ts`, `service.web.ts`, `types.ts`,
  `PushProvider.tsx`, `PushControls.tsx`, `service.test.ts`, `types.test.ts`.
- `apps/mobile/app/_layout.tsx`, `apps/mobile/app/account/[section].tsx`:
  lifecycle provider and existing account notification settings.
- `apps/mobile/src/lib/gateway.ts`, `apps/mobile/src/lib/session.ts`:
  authenticated registration/revocation/test calls and session-refresh observation.
- `backend/api/src/push.ts`, `push-events.ts`, `push.test.ts`,
  `push.integration.test.ts`, `push-workflows.test.ts`: sender, durable delivery,
  authenticated device ownership and tests.
- `backend/api/src/main.ts`, `auth.ts`, `bookings.ts`, `payments.ts`, `owner.ts`,
  `teams.ts`, `notifications.ts`: module wiring, logout cleanup and existing event hooks.
- `backend/api/prisma/schema.prisma`,
  `backend/api/prisma/migrations/202610230001_push_notifications/migration.sql`:
  additive schema for multiple devices, notification metadata and per-device delivery.
- `scripts/validate-firebase-config.cjs`, `scripts/check-push-integration.cjs`,
  root `package.json`: validation command and isolated database verification.
- `.gitignore`, `.env.example`, `apps/mobile/.env.example`, `docs/fcm.md`:
  credential exclusions, opt-in flags and operating instructions.
- Continuation setup: root `google-services.json` and `GoogleService-Info.plist`
  are genuine, unchanged client downloads, ignored by Git. `.easignore`
  explicitly includes only these public client configuration files in the EAS
  archive while retaining credential/environment/native-directory exclusions.
  `apps/mobile/eas.json` enables FCM for development builds; the Firebase helper
  also supports the monorepo-root client-file location.
- Local ignored native continuation changes: `apps/mobile/android/build.gradle`,
  `android/app/build.gradle`, `android/app/src/main/AndroidManifest.xml` and
  `android/app/google-services.json` add Firebase build configuration and
  notification metadata while retaining existing application identifiers.

Actual identifiers, retained from both Expo and the local Android project:

| Setting                       | Value                                  |
| ----------------------------- | -------------------------------------- |
| Android package/applicationId | `com.kheldim.app`                      |
| iOS bundle identifier         | `com.kheldim.app`                      |
| EAS project ID                | `1d0dc4a6-7938-4ab6-81ee-8bb30a9270b5` |
| Remote EAS project            | `@stevemusk/kheldim-platform`          |
| Expo owner, retained          | `stevemusk`                            |
| Android notification channel  | `kheldim-updates`                      |

The identifiers contain **kheldim**, including the `h`; the proposed
`com.keldim.app` differs and was not substituted. Changing an application ID can
create a different store app and invalidate signing, OAuth, deep-link, Firebase,
and installed-app associations. Store ownership/publication and access to the
retained Expo owner must be verified by the account holder. The differing old
mobile EAS project ID was replaced only after the user explicitly approved the
project ID shown above. Run `project:info` before uploading credentials or builds.
The continuation verified that project with EAS and aligned the active Expo
slug from `kheldim-nepal` to `kheldim-platform`; scheme `kheldim` and both native
identifiers remain unchanged.

React Native Firebase requires a custom native build; Expo Go and the web preview
cannot test this integration. The existing web app remains supported without
loading the native messaging service. See [Expo's Firebase guidance](https://docs.expo.dev/guides/using-firebase/).

## Firebase and Apple account actions

1. In [Firebase Console](https://console.firebase.google.com/), use the configured
   project **`go-futsal-b5618`**. The replacement Android/iOS configuration files
   now match **`com.kheldim.app`**. The earlier downloads used `com.keldim.app`
   without `h` and were not installed. No application identifier was changed.
2. Android registration and the replacement `google-services.json` are present;
   the genuine file is at the **repository root**, ignored by Git. SHA
   fingerprints are not required just to obtain an
   FCM token; configure real signing fingerprints separately for Firebase
   products that require them. Verify Google Play services on the physical test
   phone. See [FCM Android setup](https://firebase.google.com/docs/cloud-messaging/android/get-started).
3. Apple registration and the replacement `GoogleService-Info.plist` are present
   at the **repository root**, with bundle ID **`com.kheldim.app`** in the same
   Firebase project. The file is also ignored by Git. If only testing Android,
   set `FCM_BUILD_PLATFORM=android`; do not make a fake plist to satisfy a check.
4. In the Apple Developer account, confirm the App ID belongs to your team and
   enable Push Notifications. Create/use an APNs authentication key with the
   required APNs scope; upload the `.p8` key plus its real Key ID and Team ID to
   Firebase Project Settings → Cloud Messaging → the iOS application's APNs
   credentials. Never include this key in app assets or Git. Confirm the
   provisioning profile grants Push Notifications and the signed build's
   `aps-environment` matches its actual development/distribution profile.
5. In Xcode/EAS signing, enable Push Notifications and Background Modes →
   Remote notifications; review generated capabilities and provisioning before
   distribution. The config plugin supplies the APNs entitlement and
   `remote-notification` background mode, but cannot grant Apple account access.
   Use a physical iPhone for testing. See [Firebase Apple client setup](https://firebase.google.com/docs/cloud-messaging/ios/get-started)
   and [React Native Firebase iOS setup](https://rnfirebase.io/messaging/usage/ios-setup).
6. Enable the Firebase Cloud Messaging HTTP v1 API for the same Google Cloud
   project. Grant the server runtime identity permission to send messages in
   that project; keep its privileges limited to the required operations.

Client files contain public Firebase application configuration, not an Admin
private key. The project nevertheless ignores them to avoid mixing environments.
The validator checks client fields, package/bundle match, and cross-platform
project consistency; only Firebase can establish whether these credentials and
applications are authentic and accessible.

## Client configuration and builds (PowerShell)

React Native Firebase app/messaging are pinned together at **26.4.0** to remain
compatible with the project's Node 22 runtime; v27's transitive Firebase JS SDK
requires a newer Node runtime. Expo Notifications and Expo Build Properties use
the Expo SDK 57-compatible versions selected by `expo install`. Do not upgrade
individual RNFB modules independently. v26 uses modular APIs and New Architecture,
which is already enabled in this project; see [the v26 migration guide](https://rnfirebase.io/migrating-to-v26).

Dependencies are recorded in the workspace package files and lockfile. From the
repository root:

```powershell
Set-Location 'C:\Users\Naveen\Downloads\Nepal Indoor Sports Platform'
npm install
npm run firebase:check
```

Merge this into the existing `apps/mobile/.env.local`; preserve its existing
API/demo settings. Do not overwrite the file wholesale:

```dotenv
EXPO_PUBLIC_FCM_ENABLED=true
FCM_BUILD_PLATFORM=android
```

The file-path overrides `GOOGLE_SERVICES_JSON` and
`GOOGLE_SERVICE_INFO_PLIST` are optional. They can reference actual absolute
paths or EAS file environment variables instead of the default downloaded files.
Expo's app root is `apps/mobile`, distinct from the monorepo root. Without an
override, the helper checks the app directory first, then the monorepo-root
downloads; the resolved Expo `googleServicesFile` points to the actual file.
Do not create duplicate copies or alter either downloaded file to change IDs.
Never use `GOOGLE_APPLICATION_CREDENTIALS` or a service-account JSON as a mobile
client configuration file.

Validate the actual files and resolve the merged Expo configuration:

```powershell
npm run firebase:check -- --platform android --strict
Set-Location .\apps\mobile
npx expo config --type public
npx eas-cli@latest whoami
npx eas-cli@latest project:info
```

`app.config.ts` preserves the existing configuration and distribution API/demo
checks. When FCM is enabled it requires genuine matching files for the selected
target, adds Firebase app/messaging and Expo notification plugins, and adds
Android notification permission and iOS background mode. iOS **dynamic** frameworks
are configured even with push disabled because installed RNFB pods are still
autolinked. RNFB 26.4 defaults to Firebase via Swift Package Manager on current
React Native; the installed native helper explicitly rejects static linkage in
SPM mode. The integration keeps that default rather than introducing a Firebase
SDK override or disabling SPM. Use the Xcode/macOS toolchain supported by the
resolved Firebase SDK and Expo SDK 57 build image. The existing EAS profiles and
eSewa native module remain in place.

**Do not rerun prebuild on the existing local Android folder.** During this
continuation, an attempted non-clean prebuild unexpectedly started clearing the
folder and then failed on a locked build-report file. All native sources were
restored from the ignored `.dist` backup; Kotlin sources, `settings.gradle` and
`gradle.properties` were verified byte-identical to the backup. The installed
React Native Firebase plugin functions were then applied directly to add the
Google Services Gradle plugin **4.5.0**. Android's manifest now includes
`POST_NOTIFICATIONS` and the default `kheldim-updates` channel, and the genuine
Google client file was copied into the native app unchanged. Custom eSewa code
and existing identifiers were retained.

Do **not** use `--clean`, delete native directories, or replace custom native
code to get past a build error. With the reviewed native changes already present,
the local-device command is:

```powershell
npx expo run:android --device
```

Local Android compilation requires the project's supported JDK, Android SDK,
and connected device. `run:android` reuses the reviewed existing native directory.
Local iOS native
compilation requires macOS/Xcode; Windows can request an EAS iOS build.
Prebuild changes generated native files; see [Expo CNG behavior](https://docs.expo.dev/workflow/continuous-native-generation/).

The **development** EAS profile enables `EXPO_PUBLIC_FCM_ENABLED=true` and retains
`EXPO_PUBLIC_DEMO_MODE=false`. Root `.easignore` includes the two validated public
client files for remote builds without committing them to Git, and excludes
private keys, local environment files and generated native directories. Inspect
the archive before building. The existing development API URL must also be
available to EAS; ignored local `.env.local` values are not automatically uploaded.
As an alternative to uploading local client files, configure EAS file variables
named `GOOGLE_SERVICES_JSON` / `GOOGLE_SERVICE_INFO_PLIST` containing the genuine
downloads. File variables can use secret visibility; keep public feature flags
and API URL readable to the CLI. Configure the correct files/API separately for
preview/production when ready. See [EAS environment variables](https://docs.expo.dev/eas/environment-variables/).

The root `.easignore` retains native-directory exclusions so EAS can generate
them from plugins rather than upload the stale local Android folder. Verify this
and the two root client files in the archive. If native directories are included
after a future ignore-rule change, EAS will reuse them; review and retain the
existing native configuration rather than rerunning prebuild on that folder:

```powershell
$env:FCM_BUILD_PLATFORM = 'android'
npx eas-cli@latest build:inspect --platform android --profile development --stage archive --output ..\..\.dist\fcm-eas-android-archive
npx eas-cli@latest build --platform android --profile development
# Install the resulting development APK on the physical phone, then from root:
Set-Location ..\..
npm run mobile:sandbox
```

For iOS, after its genuine plist, APNs credentials, registered device, and Apple
signing are available:

```powershell
Set-Location 'C:\Users\Naveen\Downloads\Nepal Indoor Sports Platform\apps\mobile'
$env:FCM_BUILD_PLATFORM = 'ios'
npx eas-cli@latest build --platform ios --profile development
```

Install the new native build; an OTA update cannot add Firebase native modules.
Rebuild after changing client files, native plugins, or the APNs configuration.
The existing production/preview checks still require HTTPS API and demo mode off.

## Server configuration and data migration

The NestJS sender uses Firebase Admin with **Application Default Credentials**.
Prefer a deployed workload identity/service identity. For local testing only,
obtain a service-account key through the authorized Firebase/Google Cloud account,
store it outside the repository, and provide its path to the **server** process.
No Admin private-key string is added to the mobile bundle. See [Firebase Admin initialization](https://firebase.google.com/docs/admin/setup).

Merge into the existing ignored server env file used by the selected launcher:

```dotenv
FCM_ENABLED=true
FIREBASE_PROJECT_ID=
GOOGLE_APPLICATION_CREDENTIALS=
```

Use `go-futsal-b5618` for the project ID and the real external key path, or leave
the credential path unset when workload identity supplies ADC. These are server
settings, never `EXPO_PUBLIC_*`. The file path must exist in the server's own
filesystem: a WSL/Linux server needs a Linux-accessible path, not a Windows
`C:\...` path. For this project's WSL sandbox launcher, use
`.env.sandbox.local`; it creates `.env.runtime.local` internally. Restart the
server after changing environment variables.

The Prisma migration adds device registrations and a durable delivery outbox,
and extends the existing notification history instead of introducing another ORM.
Generate the client and deploy the migration using the existing environment:

```powershell
Set-Location 'C:\Users\Naveen\Downloads\Nepal Indoor Sports Platform'
npm run db:generate
# Existing configured sandbox:
npm run sandbox:migrate
npm run api:sandbox
# For the normal .env-based deployment, use npm run db:migrate instead.
```

Authenticated registration is `POST /api/v1/notifications/devices`; revocation is
`DELETE` at the same path. The service uses the authenticated user/session, a
device installation UUID/secret, platform, and FCM token. Never send another
user's ID. Each installation owns its registration; multiple devices are
supported. Token refresh updates that installation and invalid/unregistered
tokens are deactivated. Firebase payload/error logs must not contain device
tokens, message content, entry credentials, or service-account data.

Delivery is asynchronous after the workflow's database transaction commits.
Stable event references suppress duplicate enqueueing, per-device delivery
records track retry progress, and the outbox uses leases for multiple workers.
Provider/network failures must not turn a completed payment/booking into a
failure. Absolute exactly-once delivery cannot be guaranteed if a process dies
after FCM accepts a message but before database acknowledgement; the app also
deduplicates known event IDs. Monitor failed/expired outbox rows and credential
errors in deployment. Periodically prune inactive/stale tokens and choose data
retention appropriate to the deployment; see [FCM token management](https://firebase.google.com/docs/cloud-messaging/manage-tokens).

## Connected events and remaining workflow gaps

| Existing workflow                    | Push behavior                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Server-verified advance payment      | One combined booking/payment confirmation after commit; duplicate verification callbacks reuse the event reference. |
| Late verified payment needing review | Generic payment update; never claims the booking is confirmed.                                                      |
| Booking cancellation                 | Generic cancellation update after commit.                                                                           |
| Confirmed walk-in cash booking       | Booking confirmation without claiming an eSewa advance was paid.                                                    |
| Confirmed booking reminder           | Existing Redis queue schedules one reminder; worker rechecks status, recipient and booking time.                    |
| Team chat message                    | Generic alert to other team members; no message body in the push.                                                   |
| Development payment simulation       | In-app demo history only; no remote success push.                                                                   |
| Targeted team invitation             | Not connected: existing invite-code joining has no targeted invitation event/recipient workflow.                    |
| Match reminder                       | Not connected: requested participation is not an accepted/confirmed match booking.                                  |
| Tournament announcement              | Not connected: no tournament persistence or publication workflow exists.                                            |

Types and safe navigation fallbacks are prepared for the last three events, but
this integration does not fabricate these unfinished workflows. Unknown events
go to the existing notification inbox. Booking and chat details retain the
existing server authorization checks.

## Device test procedure and acceptance matrix

Remote tests require a real configured Firebase project and physical Android/iOS
devices with freshly installed development builds. Compilation, a browser
preview, an emulator-only check, or mocked Admin responses do not prove delivery.
Use generic notification text on lock screens; never send chat text, private
booking pass/QR payloads, or payment identifiers.

| Test                                            | Expected result                                                                                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in, enable notifications, grant permission | OS consent appears at the user action; Android 13+ requests notification permission; authorized token registers to the current JWT session. |
| Deny permission                                 | App remains usable, no registration/notification loop; settings action can guide the user to OS settings.                                   |
| Token refresh                                   | Same installation updates its token; old token is not left active as a duplicate device.                                                    |
| Foreground message                              | One local banner appears through Expo Notifications; no second RNFB iOS foreground banner.                                                  |
| Background message                              | OS displays the FCM notification; background handler does not create a duplicate.                                                           |
| Tap from background/terminated                  | Existing authenticated route opens; no arbitrary external URL or private entry data is trusted.                                             |
| Sign out / account switch                       | Old session's registration is deactivated; private content is not displayed to a different signed-in user.                                  |
| Missing/unknown target                          | Notifications or an existing safe route opens without inventing a booking/match/tournament.                                                 |
| Invalid token                                   | FCM unregistered/invalid-token result deactivates only the sent token, without disabling a concurrently refreshed token.                    |
| Retry/network outage                            | Durable delivery retries; committed booking/payment remains successful; no duplicate workflow event.                                        |
| Payment callback spoof / pending verification   | No payment-success notification until the existing backend verifies payment and commits.                                                    |
| Multiple phones                                 | All active registrations for the authenticated user receive the generic update.                                                             |
| iOS APNs/build configuration                    | Correct profile/capabilities; permission and APNs-to-FCM registration succeed on physical iPhone.                                           |

To obtain a token, sign in on the physical device, open **Account → Notifications**,
and tap **Enable push notifications**. Grant OS permission. In a development build,
tap **Show FCM test token** and copy/select the displayed token locally; the app
does not log it. This diagnostic is not included in production UI. Then use
Firebase Console → Messaging → Send test message with that token.
Send generic text. Background the app to see the system notification. Use the
development **Send test notification** action to exercise foreground local banners.
Console notification-only tests are intentionally ignored by the foreground
handler and cannot exercise routing because they lack Keldim's event metadata.
Exercise those through the real authorized booking/team/chat workflows after
server ADC is configured. The development **Send test notification** action targets
only the signed-in user's active registered devices and requires server-side
`FCM_TEST_SEND_ENABLED=true`; the endpoint is unavailable in production. This
tests the server's outbox and ADC without creating a booking or payment. Do not
post raw FCM tokens in issues, source files,
screenshots, analytics, or shared logs.

Run repository checks from the root:

```powershell
npm run typecheck
npm run lint
npm test
npm run firebase:check
# With the existing local PostgreSQL/Redis running; creates and drops only a fresh test DB:
node --env-file=.env.runtime.local scripts/check-push-integration.cjs --bookings
```

## Implementation verification (23 October 2026)

- `npm run build`, workspace TypeScript checks and repository lint passed.
- Unit suite: **111 passed**; 17 database integration tests are opt-in in the
  default run and were run separately below.
- Fresh isolated PostgreSQL database: all four migrations applied; **8 push
  integration tests** and **9 existing booking/payment integration tests passed**.
  The temporary database was removed. Firebase and payment adapters were fake;
  these tests did not send a message or charge a payment.
- Retry tests exposed a timezone bug against PostgreSQL configured for
  Asia/Kathmandu. Queue timestamps and lease comparisons now use UTC; partial
  retry tests passed after that correction.
- After isolated checks passed, the additive push migration was applied to the
  existing local `kheldim_sandbox` database. Deployment databases still require
  the normal migration step. No venue/booking data was reset or seeded.
- Android, iOS and web JavaScript/Hermes exports passed with push disabled.
  This is bundling, **not** a native APK/IPA compilation or delivery test.
- The original implementation's merged Expo config retained `com.kheldim.app`,
  the approved EAS project ID and existing plugins. At that time strict enabled
  Android validation correctly failed because no matching client file existed.
  The continuation now supplies genuine matching client files; fresh validation
  results are reported separately from this historical check.
- Native compilation was not run during the original implementation:
  configuration/provisioning were missing, the local Android SDK/ADB was not
  found, and local iOS compilation
  needs macOS/Xcode. No native directories were regenerated.

## Continuation verification (23 October 2026)

- Both genuine replacement files passed strict validation against
  `com.kheldim.app` and their shared Firebase project/sender identity.
- Enabled Expo configuration introspection passed, including iOS
  `aps-environment: development` and the `remote-notification` background mode.
- Mobile, API and domain TypeScript checks, lint and **53 notification-focused
  tests passed**.
- EAS confirmed `@stevemusk/kheldim-platform` uses the preserved project ID.
  Android development build was submitted successfully and its last checked
  status was **IN_PROGRESS**:
  [view build 6acb5656](https://expo.dev/accounts/stevemusk/projects/kheldim-platform/builds/6acb5656-7c22-40d0-b5c0-92292cabba06).
  Submission does not prove native compilation or device delivery.
- iOS development build submission stopped at credential setup: EAS has no
  suitable internal-distribution signing credentials. The account holder must
  run `npx eas-cli@latest build --platform ios --profile development` from
  `apps/mobile`, sign in to the Apple Developer team, and register the test
  device/provisioning profile. No Apple account information was invented.
- Local Android native files were restored and updated as described above;
  remote EAS builds exclude this folder and generate native projects from the
  configured plugins.
- All 36 backed-up native source files were compared after restoration. Only
  the intended two Gradle files and Android manifest differ; existing Kotlin,
  signing files and native settings were preserved. Firebase client copies
  remain byte-identical to the supplied downloads.

The physical-device matrix above remains pending until server ADC, APNs
credentials and signed custom builds are available. Matching client files are
now present, but no FCM-enabled native build or device delivery is claimed by
that validation alone. End-to-end push delivery is not yet established.
