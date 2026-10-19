# eSewa native sandbox integration

Android/iOS use the official eSewa SDK through the local Expo module in
`apps/mobile/modules/kheldim-esewa`. Web uses the separate server-signed ePay checkout.
Expo Go cannot load the native SDK. Use a custom development build.

## Server configuration

Run `npm run sandbox:configure` from the repository root. This creates an ignored
`.env.sandbox.local` with the public eSewa UAT SDK and ePay credentials, separate
random application secrets, and an 8% advance. Existing configuration is preserved.
Set `DATABASE_URL` and `REDIS_URL` to your running development services, then run:

```sh
npm run db:generate
npm run sandbox:migrate
npm run sandbox:seed
npm run api:sandbox
```

For a physical phone, expose your development API through an HTTPS development
endpoint and set `PUBLIC_API_URL` to it. Set `PUBLIC_APP_URL` for web payment returns.
Do not use a phone's `localhost` to reach your computer.

The provided public SDK keys are configured as `ESEWA_SDK_CLIENT_ID` and
`ESEWA_SDK_SECRET`. The unrelated `ESEWA_SECRET` is the ePay HMAC signing key.
Never substitute one for the other. The SDK keys are delivered to the authenticated
booking owner when starting checkout and are necessarily accessible to the native
SDK. Transaction-verification credentials remain on the server:

```dotenv
ESEWA_VERIFY_MERCHANT_ID=
ESEWA_VERIFY_MERCHANT_SECRET=
```

Obtain those verification credentials from eSewa. Until configured, sandbox SDK
testing can open checkout, but successful test debits **do not confirm bookings**.
The UI labels this limitation. No client callback, redirect, or claimed amount is
accepted as payment proof. Production native checkout is blocked without verification.

## Build and run

In `apps/mobile/.env.local` (ignored), configure:

```dotenv
EXPO_PUBLIC_DEMO_MODE=false
EXPO_PUBLIC_API_URL=https://YOUR-DEVELOPMENT-API/api/v1
```

Then, in `apps/mobile`:

```sh
# Android: requires JDK and Android SDK; or use EAS below.
npx expo run:android

# iOS: requires macOS and Xcode; or use EAS below.
npx expo run:ios

# Start Metro for the installed custom development app.
npx expo start --dev-client
```

For cloud development builds, configure your Expo/EAS project and the same public
API URL in its development environment, then run:

```sh
npx eas-cli build --profile development --platform android
npx eas-cli build --profile development --platform ios
```

iOS device builds require Apple signing/provisioning. The SDK binaries are included
in the local module and require rebuilding the native app when changed. JS exports
and Expo autolinking checks do not establish native compiler/device compatibility.

## Flow and verification

1. Select any available hours and gear. Review creates a server-priced ten-minute hold.
2. The compact review dialog displays the recorded total, advance, and remaining balance.
3. Pay opens the native SDK in test mode. The server supplies the unique payment product ID
   and recorded advance amount; the app cannot supply its own charge.
4. SDK success triggers authenticated server verification against eSewa's transaction API.
   Product ID, exact paisa amount, provider reference, and COMPLETE status must match.
5. Only a server-confirmed booking opens the booking pass. Cancellation, pending, failed,
   malformed, and unverified responses never show success. A late verified payment moves
   the expired/cancelled hold to refund review instead of reclaiming its hours.
6. Check payment status reconciles a missed SDK callback using the stored product ID.

Retry verification before retrying payment after an interrupted or uncertain result.
Recorded selected-hour snapshots preserve gaps, prices, and duration on the confirmed pass.
The database migration backfills existing single-hour bookings and keeps their recorded totals.

For a dedicated test database, set `RUN_INTEGRATION=true` and run
`npm run test:integration:sandbox`. The integration tests create and remove their own
fixtures. Provider responses are mocked in tests; they do not debit an eSewa wallet.

## Official sources

- [Android SDK](https://developer.esewa.com.np/pages/Android)
- [iOS SDK](https://developer.esewa.com.np/pages/iOS)
- [Official Flutter distribution containing the current Android AAR](https://developer.esewa.com.np/pages/Flutter)
- [Test credentials](https://developer.esewa.com.np/pages/Test-credentials)

The supplied credentials remain sandbox-only. Live setup requires eSewa onboarding,
live SDK and verification credentials, production HTTPS configuration, real SMS
configuration, and device/UAT validation before accepting real payments.
