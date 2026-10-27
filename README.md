# Kheldim · Book. Play. Belong.

React Native / Expo mobile app for **iOS and Android**, with a NestJS / PostgreSQL / Prisma booking API. Home uses readable mobile text and controls, locally packaged sport artwork, scrolling arena cards, and five-tab navigation. Featured arenas appear below the opening view as you scroll. The remaining Kheldim screens follow the supplied booking/account screenshots.

## Run the mobile app

```sh
npm install
npm run build -w @kheldim/domain
npm run mobile
```

Scan the development QR with a compatible Expo Go, or use `npm run preview` for a browser preview of the same React Native code. The default local build is **explicit demo mode**: sample venues, test OTP `123456`, simulated payment, and device-local demo bookings. Nothing is charged or reserved at a real venue. Venue photos are illustrative development fixtures, not verified photographs of the named businesses.

For API mode, copy `apps/mobile/.env.example` to `apps/mobile/.env.local` and set
`EXPO_PUBLIC_DEMO_MODE=false`. Local development uses
`EXPO_PUBLIC_API_URL=http://localhost:3001/api/v1`: the app sends requests through
the browser/Metro host, and Metro forwards them to the backend. A phone connects
using the current Metro QR/link; no saved LAN API address is needed. Explicit hosted
HTTPS API URLs are used directly. Restart Expo after changing environment values.

Native eSewa checkout requires a custom Kheldim development build; Expo Go can only
preview this SDK flow. After configuring and starting the sandbox API, run
`npm run mobile:sandbox` from the root and open the installed Kheldim development
app. This explicitly disables preview mode and checks API readiness. See
[native eSewa setup](docs/esewa-native.md) for build instructions and credentials.

For this Windows project's existing WSL sandbox, use two PowerShell terminals at
the repository root:

```powershell
# Terminal 1: starts the local databases, NestJS, and Windows API forwarding.
npm run api:sandbox
# Wait for "Sandbox API ready" and keep this terminal open.

# Terminal 2: browser version, or mobile:sandbox for the custom phone app.
npm run web:sandbox
```

Open `http://localhost:8081`. `web:sandbox` passes `--web` directly, including on
PowerShell/npm versions that consume forwarded options. The launcher reuses a
healthy API and discovers the current WSL address automatically. It uses the
existing isolated WSL runtime and ignored service credentials; it does not install
WSL or database binaries. Without that setup, follow the Docker instructions below
and use `npm run api:sandbox:docker` for the backend.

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
