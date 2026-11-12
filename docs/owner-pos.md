# Turf owner POS

Venue owners and their staff run the venue day to day from one of two front ends. Both use the same owner API, so a booking taken on the phone appears on the counter computer straight away, and the reverse.

| Front end               | Where                                             | Who it is for                                                          |
| ----------------------- | ------------------------------------------------- | ---------------------------------------------------------------------- |
| Cloud POS (web)         | `apps/venue/owner/webportal` (Next.js, port 3200) | The counter computer or a laptop at the venue                          |
| Turf owner mode (phone) | `apps/mobile` (`/owner` route, `src/owner/`)      | The owner or staff on their phone, in the same Kheldim app players use |

## What it does

Both front ends have the same sections:

- **Overview** ("Arena overview"): today's bookings, completed, remaining, free court-hours, money collected today, outstanding balances, occupancy and live courts; a Mon–Sun chart of bookings or revenue; booking sources (app, walk-in, phone); live court status; today's bookings; and a "needs attention" list (balances to collect, app bookings waiting for payment, maintenance blocks). Any date can be viewed.
- **Booking calendar**: every court, hour by hour ("6–7 AM", "7–8 AM" … "8–9 PM"), for a day, filtered by sport when the venue has more than one. A free hour opens the walk-in POS with that court and hour already chosen. A booked hour opens the booking.
- **Walk-in POS**: one box per sport (Futsal, Cricsal, Swimming …), and inside it one lane per court with every hour of the day as a cell showing its live status: available (with its price, marked Peak or Saver when dynamic pricing changes it), booked (customer initials and source), on hold (a player is paying in the app), in play, checked in, blocked or past. Hours someone books elsewhere flash with a NEW badge and a toast, and are dropped from the ticket if they were picked. Tapping a booked hour opens the booking. Typing a mobile number suggests returning players. Choose one or more hours on one court, enter the customer's name and mobile number, mark it as walk-in or phone booking, then take full payment, part payment or pay later (cash, eSewa QR, card or bank). It ends with a celebration screen (confetti, a stamped ticket, the totals counting up) and a receipt (printed on the web, shared from the phone). Confetti and other motion are skipped when the device asks for reduced motion.
- **All bookings**: search by name, phone or booking code, filter by state, then collect a balance, check the player in, cancel a counter booking or print/share a receipt or invoice.
- **Billing & payments**: money received in a period by method, plus balances still to collect.
- **Courts & pricing**: courts grouped by sport. Managers add courts under a sport category (futsal, basketball, box cricket …) or a new category such as Swimming or Cricsal, which then joins Kheldim's sports list. Hourly base price per court (optionally repricing hours already open for booking that nobody has booked), turning a court on or off, and blocking or reopening any set of hours: pick them on an hour grid (for example 6–9 AM and 1–3 PM), optionally repeated for 7 or 30 days.
- **Offers**: coupon codes that only work at this venue. The venue funds the discount.
- **Customers**: who has played at the venue, how often and how much they spent.
- **Staff**: the owner adds managers and cashiers by mobile number.
- **Reports**: bookings, booking value, money received and Kheldim commission over 7, 30 or 90 days, by day, court, source, hour and payment method. CSV export is on the web POS.
- **Settings**: opening and closing hours, the free-cancellation notice and amenities.

## Roles

Staff are stored in `VenueStaff`. The venue owner is `Venue.ownerId`.

| Role    | Can do                                                                                                                              |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Cashier | Overview, calendar, walk-in POS, bookings (collect, check in, cancel counter bookings), payments, customers, view courts and offers |
| Manager | Everything a cashier can do, plus add courts, change prices, block time, run offers, change venue settings and see reports          |
| Owner   | Everything, plus add and remove staff                                                                                               |

The API checks the role on every request (`OwnerPosService.access`). Hiding menu items in the front ends only keeps the screens tidy. Staff can only work at venues that Kheldim has approved. The owner can also see a venue that is still waiting for approval.

## Money

- `Booking.channel` records where a booking came from: `APP`, `WALK_IN` or `PHONE`.
- Money taken at the counter is recorded in `VenuePayment` (amount, method, who recorded it). Online eSewa money stays in `Payment`.
- For any booking: **paid** = the verified online payment plus the sum of its `VenuePayment` rows, and **outstanding** = total minus paid.
- A counter booking is confirmed at once with `advance = 0` and `remaining = total`. The database check `Booking_money_integrity` still requires an advance on `APP` bookings.
- Counter bookings carry the standard Kheldim commission (`COMMISSION_BPS`) in `CommissionEntry`, just like the earlier owner walk-in flow and app bookings. If counter bookings should be commission-free, that is a business decision and a one-line change in `OwnerPosService.counterBooking`.
- Only counter bookings (walk-in or phone) can be cancelled from the POS. App bookings keep the player-facing cancellation and refund rules.
- Blocks set `Slot.blocked` and `Slot.blockReason`. Hours that are already booked, held or past are never blocked.
- Slots are one hour long. A venue's opening and closing hours (Settings) decide which hours exist; without them, a court added in the POS gets 6 AM–9 PM.

## Dynamic pricing

Managers set **price rules** under Courts & Pricing, on the web or the phone: an hourly price for Mon–Fri, Sat & Sun, every day, chosen weekdays or one holiday date (Dashain, Tihar …), over an hour window (all day, morning, midday, evening or any range), for all courts or one court. Examples: "Weekend peak · Sat, Sun · NPR 2,200", "Afternoon saver · Mon–Fri 11 AM–3 PM · NPR 1,200".

- When several rules match an hour, a holiday date beats weekdays, a court's own rule beats an all-courts rule, then the narrower hour window wins, then the newer rule. Hours no rule covers use the court's base price. The logic is `priceFor` in `packages/domain/src/pricing.ts`, shared by the API, web POS and phone.
- Saving or removing a rule reprices every future hour that nobody has booked or is holding (`reprice` in `backend/api/src/pricing.ts`), and the player app shows the new prices live. Booked hours keep the price they were sold at. New hours from the slot planner and new courts are priced with the rules too.
- The web POS shows a 7-day **price map** per court (amber above base, blue below).
- Stored in `PriceRule` (migration `202610300003_price_rules`, with database checks on hours, price range and weekdays/date).

## Live sync

When a court hour is taken or freed anywhere, every screen showing that venue updates within about a second: the player app's slot pickers, the web POS and the phone POS. This covers app holds and payments, counter bookings, cancellations, expired holds, blocks, price changes and new courts.

- The API publishes the venue id on the Redis channel `kheldim:availability` (`AvailabilityFeed` in `backend/api/src/realtime.ts`), so it works across several API instances.
- `GET /api/v1/availability/stream` is a public Server-Sent Events stream (`availability` events carry only a venue id; `ping` every 20 s). `?venueIds=a,b` narrows it.
- The web POS listens through its own `/api/live` route (same origin, signed-in only) and shows **Live** in the top bar while connected.
- The mobile app reads the stream with `XMLHttpRequest` (`apps/mobile/src/lib/live.ts`) while it is in the foreground, and catches up when it returns from the background.
- Screens still poll, so a dropped connection only delays updates.

## API

Every route is under `/api/v1/owner` and requires a signed-in user (the normal phone-OTP customer session).

- `GET workspaces`, `GET me`
- `GET venues/:venueId/dashboard?date=`, `calendar?date=`, `bookings?date|from|to|state|search`, `payments?from&to`, `courts`, `customers?q=`, `reports?from&to`, `reports/export?from&to` (CSV)
- `GET bookings/:id`
- `POST venues/:venueId/counter-bookings` (needs an `Idempotency-Key` header)
- `POST bookings/:id/payments`, `POST bookings/:id/check-in`, `POST bookings/:id/cancel`
- `GET sports`, `POST venues/:venueId/courts` (`sportId`, or `sportName` for a new category)
- `GET|POST venues/:venueId/price-rules` (`label`, `courtId` or null, `days` or `date`, `fromHour`, `toHour`, `price`), `DELETE venues/:venueId/price-rules/:ruleId`
- `PATCH courts/:courtId`, `POST|DELETE courts/:courtId/blocks` (`date`, `hours: [6,7,8,13,14]`, `days`, `reason`; the older `fromHour`/`toHour` still works), `PATCH venues/:venueId`
- `GET|POST venues/:venueId/offers`, `POST venues/:venueId/offers/:offerId/disable`
- `GET|POST venues/:venueId/staff`, `DELETE venues/:venueId/staff/:userId`

Every change writes an audit log entry. Integration tests: `backend/api/src/owner-pos.integration.test.ts` (run with `RUN_INTEGRATION=true`).

## Web POS security

- Sign-in is the same phone OTP players use. A number that is neither a venue owner nor staff is turned away after the code.
- The browser never sees the access or refresh token. Route handlers in `app/api/*` keep them in httpOnly, SameSite=Strict cookies (`__Host-` prefixed in production) and call the API from the server, refreshing the session when it expires.
- Every request that changes data must carry the `x-kheldim-pos` header and come from the same origin. This blocks cross-site form posts.
- Strict security headers and a Content Security Policy are set in `next.config.ts`.

## Running it locally

1. Start PostgreSQL, Redis and the API as described in the README. Set `KHELDIM_API_URL` for the web POS (see `apps/venue/owner/webportal/.env.example`).
2. Web POS: `npm run owner-portal`, then open http://localhost:3200. Set `OWNER_COOKIE_INSECURE=true` only if you open it over plain HTTP from another device.
3. Phone: start the mobile app with `EXPO_PUBLIC_DEMO_MODE=false` and `EXPO_PUBLIC_API_URL=http://<your computer's LAN IP>:<API port>/api/v1`. Sign in with an owner's or staff member's number and you land in turf owner mode. Players with a workspace can also open it from Profile → "Open turf owner mode". The demo build keeps the older offline owner screen.
4. Without an SMS provider, set `OTP_DEV_CODE` to a 6-digit code in your local `.env` (only with `SMS_MODE=development`). That code then signs in any number. The API refuses to start if it is set in production.

The seed makes `+9779800000001` the owner of the sample venues.
