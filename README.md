# Kheldim · Book. Play. Belong.

React Native / Expo mobile app for **iOS and Android**, with a NestJS / PostgreSQL / Prisma booking API. The main Home now matches the original PlaySpot Figma frame (2:15), using its exact court photos, SVG icons, layout and five-tab navigation. The remaining Kheldim screens follow the supplied booking/account screenshots.

## Run the mobile app

```sh
npm install
npm run build -w @kheldim/domain
npm run mobile
```

Scan the development QR with a compatible Expo Go, or use `npm run preview` for a browser preview of the same React Native code. The default local build is **explicit demo mode**: sample venues, test OTP `123456`, simulated payment, and device-local demo bookings. Nothing is charged or reserved at a real venue. Venue photos are illustrative development fixtures, not verified photographs of the named businesses.

For API mode, copy `apps/mobile/.env.example` to `apps/mobile/.env`, set `EXPO_PUBLIC_DEMO_MODE=false` and point `EXPO_PUBLIC_API_URL` at your API. A physical phone needs your computer's LAN IP. Restart Expo after changing environment values.

## Run the API

```sh
# Copy .env.example to .env and replace all three secret placeholders.
docker compose up -d
npm run db:generate
npm run db:migrate
npm run db:seed
npm run api
```

Swagger: `http://localhost:3001/api/docs`. Development SMS returns a random test OTP in its response. `PAYMENT_MODE=development` permits authenticated test verification, which is disabled in production. Real checkout requires eSewa merchant/UAT credentials, a reachable callback URL and SMS gateway. The API refuses unsafe production configuration.

Development seed owner phone: `+9779800000001`. Owner role is never granted by the frontend's role selector. Set actual product identities and EAS project before builds; `apps/mobile/eas.json` includes preview APK and production profiles. Windows cannot produce an iOS binary locally; EAS or a Mac is required.

## Included

- Phone OTP authentication, secure native sessions, refresh rotation and logout.
- Multi-sport venue discovery, saved arenas, court/date/hour availability.
- Equipment size/quantity selection and server-owned totals.
- Expiring slot holds, idempotent booking, inventory checks, eSewa signatures and server verification.
- Confirmation, opaque QR pass, human code, history and cancellation/refund-review state.
- Open matches and join requests, team creation/invite codes and persisted text chat.
- Profile, rewards ledger display, in-app notifications, store browsing and local kit list.
- Responsive owner overview/sidebar, availability calendar, cash walk-in drawer, customer/payment records and QR camera/code check-in with venue authorization.
- Prisma migration/seed, Docker services, CI, domain tests and database integration tests.

## Validation

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run export -w @kheldim/mobile
npm run export:native -w @kheldim/mobile
```

Run `RUN_INTEGRATION=true npm test` with PostgreSQL and Redis configured to execute concurrency and payment integration tests. Use PowerShell environment syntax on Windows. See [implementation status](docs/implementation-status.md) for verification results and scope, and [deployment](docs/deployment.md) for environment/device setup.

The complete ecosystem in the brief is a multi-phase roadmap. The public Next.js website, advanced owner editing/admin operations, push delivery, tournaments, automated refunds, marketplace checkout, advanced chat/media and production AWS deployment remain future work. Native exports are JavaScript bundles; signed Android/iOS builds still require device QA and EAS account/project configuration.
