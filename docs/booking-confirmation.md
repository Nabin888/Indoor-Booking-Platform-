# Booking confirmation frontend

The existing `/booking/[id]` route now presents the confirmed booking as one ticket, a recorded payment summary, and three next actions. It queries the existing booking, venue, and sport catalog. Backend, authentication, booking creation, payment intents and verification are unchanged. The only checkout adjustment is a navigation flag on its two existing confirmed-state redirects, used to identify the first success entrance.

Confirmation requires a CONFIRMED/CHECKED_IN record with valid dates, a reference, and consistent recorded integer-paisa amounts. Pending, expired, cancelled, refund-related, missing and incomplete records show a neutral state with My Bookings. The total, advance and remaining amounts always come directly from the saved booking, including recorded gear. The percentage labels reflect the saved split: an older 10% booking remains 10% on this screen rather than being re-priced at 8%.

Venue address, coordinates, sport and court type come from the existing catalog when available. Missing metadata is labelled or its action disabled; sample addresses and prices are not substituted. The pass uses the existing QR payload only. Demo records show a labelled non-entry placeholder instead.

- View my booking opens the same booking's existing route in pass/detail mode (`?view=pass`); its next action returns to My Bookings.
- Directions opens Google Maps using the venue coordinates, falling back to its catalog address.
- Sharing uses the native share sheet / Web Share API, then clipboard on supported browsers. If unavailable, selectable summary text is offered for copying. Shared summaries exclude booking references, entry tokens, payment identifiers, customer information and payment amounts.
- Download exports a self-contained SVG pass: browser download, Android's user-selected document directory, or the iOS save/share sheet. Existing QR content is exported from the rendered QR. No new entry credential is generated. Demo filenames and pass artwork prominently state DEMO and not valid for entry. iOS cache exports are removed after the share/save sheet completes. The already-installed Expo file-system module is declared as a direct dependency.

The 420ms checkmark entrance and 1-second confetti burst are non-interactive and do not loop. They run only when the existing post-payment redirect supplies `confirmed=1`. Seen booking IDs are remembered locally; reopening a pass or reloading does not replay the celebration. Reduced-motion preferences suppress the movement, including preference changes during setup.

Isolated preview (development + demo mode only):

- `/booking-preview`: 2-hour booking, NPR 4,000 recorded total (including gear), NPR 320 paid, NPR 3,680 remaining.
- `?scenario=single`: 1 hour, NPR 2,000 / 160 / 1,840.
- `?scenario=long`: long venue, court and booking-reference wrapping.
- `?scenario=legacy`: recorded 10% split.
- `?scenario=pending`, `failed`, `missing`, `invalid`: neutral states.

Preview fixtures are separate from the real booking route and never saved as bookings. The preview route does not display a mock confirmation in production builds. The time-booking prototype and its payment integrations are outside this change.

Checks:

```powershell
npm run typecheck
npm run lint
npm test
node scripts/check-booking-confirmation.cjs
```

The browser check uses the running Expo preview on localhost:8081 and local Playwright Chromium. It verifies recorded totals, single/multiple hours, responsive layouts at 320/360/390/768/1440px, long names, keyboard focus, directions targets, sharing/copy fallbacks, the labelled demo download, pass navigation, neutral states, once-only animation, reduced motion, and absence of booking/payment mutations. Captures are `.dist/screenshots/confirmation-*.png`. Native share sheets and document pickers require physical-device QA; native bundle exports verify compilation.
