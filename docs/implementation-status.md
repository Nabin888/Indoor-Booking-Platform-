# Delivery status

The supplied screens are implemented as a React Native / Expo app for iOS and Android, with a responsive owner workspace in the same app. This is a working booking vertical slice; the larger ecosystem in the master brief still has later phases.

## Implemented

- Original PlaySpot Home from Figma frame 2:15: exact locally packaged photos/SVG icons, proportional 900 × 1850 design layout, Royal/Velocity nearby cards, three featured arena cards and the raised Book Now action. The five tabs are Home, My Bookings, Book Now, Chat and Stores. Profile and Community remain accessible from the header/Chat screen. Kheldim account/booking screens follow the other supplied references.
- Functional sport, venue, date and time selection, cached catalog, favorites, rental sizing/quantity, booking review and advance/balance breakdown.
- Phone OTP, secure native sessions, refresh rotation and logout. Demo and API gateways are explicit and separate.
- NestJS booking API, Prisma schema/migrations/seed, PostgreSQL slot uniqueness, Redis contention locks, inventory reservations, idempotency keys and expiring holds.
- Configurable 8% platform commission on court revenue, deducted from venue proceeds. No player commission surcharge. The configurable online advance defaults separately to 10%.
- eSewa signed checkout, callback signature verification, server transaction verification, late-payment refund review and BullMQ verification retries.
- QR/code pass, booking history, cancellation/refund-review status, authorized owner check-in, in-app notifications and reminders.
- Open matches, persisted join requests, team creation/invite codes and persisted text chat refreshed every five seconds.
- Responsive owner sidebar/overview, weekly booking chart, source breakdown, live court status, day calendar backed by slot availability, customers, payment records and cash walk-in drawer. Walk-ins reserve inventory, record full cash payment, issue a pass and write commission/audit records; repeated requests do not duplicate confirmation.
- Store browsing, category/search filters and device-local kit list. No marketplace ordering.
- Docker development services, CI validation and dependency audit gate.

## Verification

- Lint and all workspace TypeScript checks passed.
- Domain and API compilation passed.
- 19 unit tests passed. Five PostgreSQL/Redis integration tests were skipped locally because those services/tooling are unavailable. The new integration case covers full cash payment, idempotent retry and 8% commission excluding rental revenue.
- Browser journey passed: discovery, rental sizing, OTP, reservation, simulated payment, QR, history, match request, team creation and chat.
- Responsive/negative browser checks passed at 360, 390, 768 and 1280 px, including invalid phone/OTP and invalid owner check-in code.
- Desktop owner browser checks passed at 1440 px: login, calendar, cash walk-in, customer display and paid record.
- Home, login, explore, community, profile and store screens were captured and visually reviewed; no uncaught render errors.
- iOS and Android Hermes bundle exports passed with the final pinned native dependencies. Web export is also part of the delivery checks. These are bundles, not signed app binaries or real-device QA.

Preview: `npm run preview`, then open http://localhost:8081. Demo OTP: `123456`. Choose Turf owner to inspect the owner workspace. Browser check scripts are `npm run test:ui`, `npm run test:ui:extra` and `npm run test:ui:owner`; they require the local preview and Playwright Chromium. Screenshots are in `.dist/screenshots`.

Exports use separate output folders: `apps/mobile/dist/web` and `apps/mobile/dist/native`.

## Remaining setup and product work

1. Start PostgreSQL and Redis, apply migrations/seed, run all five integration tests, and exercise the app in API mode.
2. Connect the SMS gateway and eSewa UAT merchant credentials; validate success, failure, duplicate callbacks, timeouts, expiry and late capture. eSewa status endpoint and response formats are configurable for the merchant environment.
3. Resolve dependency advisories before release. The last installation audit reported 38 issues (26 high, 12 moderate), with no critical issues after updating Vitest. Several are transitive Expo/Metro/Prisma tooling issues. CI blocks high-severity findings; incompatible framework downgrades are not an appropriate shortcut.
4. Run Android/iPhone device QA for safe areas, keyboards, camera, secure storage, app resume, connectivity loss, payment return links and accessibility. Configure app identities/accounts and produce internal APK/TestFlight builds through EAS.
5. Configure HTTPS staging, backups, monitoring, real venue media/data, refund operations and reviewed legal/privacy content.
6. Add advanced owner editing/operations and admin tools, then later ecosystem phases.

Not implemented: public SEO website; separate Next.js admin suite; owner pricing/maintenance/staff editing; email/password or Google/Apple/Facebook auth; push delivery; automated provider refunds/settlements; host approval UI for match requests; advanced chat/media/WebSockets; tournament fixtures/registration; marketplace ordering; production AWS resources; signed store submissions. Social buttons explain that mobile OTP is currently available. Favorites and kit lists are device-local.

Figma access became available for the corrected Home implementation. Its exact assets and source node mapping are documented in `apps/mobile/assets/playspot/manifest.json`; no temporary Figma URLs are used at runtime. Other sample media is attributed in `apps/mobile/assets/venues/sources.json`. Dates/availability remain live rather than freezing the old date printed in the reference. Demo bookings/payments/passes have no real-world validity.

Run `npm run test:ui:home` to verify the supplied 319 × 656 reference size, three additional phone sizes, every primary tab, sports filtering, Quick Book choices and packaged asset decoding. The full screenshot gallery is `.dist/screenshots/index.html`; regenerate it after browser checks with `node scripts/build-screen-gallery.cjs`.
