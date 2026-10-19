# Book Your Court prototype

Route: `/venue/royal-futsal` (or any existing venue ID).

The screen reads the existing venue catalog and uses local sample courts, availability, prices, and gear. It does not request live availability, persist booking drafts, create reservations, navigate to authentication/checkout, or initiate payment. Confirm & Pay updates an inline preview message only. Backend services, authentication, and payment integration are unchanged.

The layout uses the available viewport height. On mobile, a non-scrolling payment footer sits below the flexible scrolling content and respects the bottom safe area. The footer shows court subtotal and selected duration, gear subtotal, total, 8% advance, remaining 92%, a lime CTA, and an eSewa preview indicator. Its actual layout height is reserved by flex layout; content is never positioned beneath it. Gear expansion stays inside the scroll. On larger phones the compact venue/court/date controls stay at the top; on short screens or native larger text settings they join the scroll so all controls remain reachable. Desktop uses an independently visible side summary. Web dynamic viewport height is scoped to the venue route; unrelated screens retain their layouts.

There are 15 full-hour tiles in three columns and five rows, from 6–7 AM to the final 8–9 PM slot. Tapping toggles only that hour; selecting separate ranges never fills gaps. Selected duration is calculated from the number of selected hours. Consecutive hours are grouped in the summary. Court/date changes remove unavailable hours while retaining valid ones and explaining what changed. Booked and elapsed/started slots are disabled. A 30-second refresh revalidates selections as time passes. Dates and slot starts use Asia/Kathmandu.

Prices use integer paisa. Court charges sum the individually selected hours. Gear costs unit price × quantity, per item per booking. Advance is rounded once to 8% of the total; remaining is total − advance. No extra fees are added. This local advance calculation is separate from existing backend configuration.

Sample scenarios before venue opening:

- Court 2, 6–9 PM: NPR 2,000 + NPR 2,000 + NPR 2,100 = NPR 6,100. Pay now NPR 488; at venue NPR 5,612.
- Court 2, 6–7 AM and 8–9 AM: two separate hours; 7–8 AM stays unselected.
- Court 2, 8–9 AM and 11 AM–12 PM: NPR 2,700. Two boots and one pair of socks add NPR 480, giving NPR 3,180 total, NPR 254.40 advance, and NPR 2,925.60 at venue.
- Court 1 and the next sample date have 8 AM booked. Switching from a selection containing 6 AM and 8 AM removes 8 AM while preserving 6 AM.

Verification:

```powershell
npm run typecheck
npm run lint
npm test
node scripts/check-court-prototype.cjs
```

The browser check requires the running Expo preview at localhost:8081 and the project's Playwright Chromium installation. It freezes browser time before opening hours, checks initial footer visibility at five viewport sizes (including 360 × 800 and 390 × 844), verifies three-column/five-row tiles, independent toggles and grouped summaries, exact money and gear, court/date revalidation, elapsed times, keyboard focus, larger text, scroll clearance, and absence of booking/payment mutations. Captures use `.dist/screenshots/court-*.png`. The legacy `smoke-ui.cjs` assumes the previous reservation flow; use this dedicated check for the frontend-only route.
