# Kheldim admin portal

The admin portal (`apps/admin`, Next.js 16) lets Kheldim staff run the platform without code
changes: venue verification, bookings, refunds, finance, offers, announcements, push campaigns,
staff access, audit logs, system health and emergency controls. All rules are enforced by the
NestJS API (`backend/api/src/admin`); the portal only displays what the API allows.

```
Browser ──(httpOnly cookie)──▶ Portal (Next.js, :3100) ──(Bearer, server-side)──▶ API /api/v1/admin/*
                                 │  /api/session/*  sign-in steps; turns the session token into a cookie
                                 └  /api/admin/*    same-origin proxy; CSRF header + Origin check
```

The staff session token never reaches browser JavaScript. The API URL is server-only
(`KHELDIM_API_URL`); it is not in any client bundle.

## Run it locally

1. **Database.** Apply migrations (adds admin, venue-review, offer, content, campaign, refund and
   settings tables; existing venues stay live as `APPROVED`):
   ```bash
   npm run db:migrate
   ```
2. **API environment** (`.env`, see `.env.example`). Add a unique `ADMIN_ENCRYPTION_KEY` (32+ random
   characters, different from the other secrets) and `ADMIN_PORTAL_URL=http://localhost:3100`.
   Admin endpoints answer `503` until the key is set. `ADMIN_MFA_REQUIRED=false` (default) means
   email + password sign-in; set it to `true` to also require an authenticator app.
3. **First Super Admin.** On the server (shell + database access is the trust anchor):
   ```bash
   npm run admin:bootstrap -- --email you@example.com --name "Your Name"
   ```
   It prints a single-use setup link (72 h). Open it and choose a password (with
   `ADMIN_MFA_REQUIRED=true` you also scan a QR code and store recovery codes). It refuses to run if
   a Super Admin exists.
   Lost access to the only Super Admin account: `npm run admin:bootstrap -- --recover you@example.com`.
4. **Start** the API (`npm run api`) and the portal:
   ```bash
   cp apps/admin/.env.example apps/admin/.env.local   # set KHELDIM_API_URL if not :3001
   npm run admin                                        # http://localhost:3100
   ```

## Roles and permissions

Permissions live in one registry, `packages/domain/src/admin.ts` (`PERMISSIONS`), shared by the API
(enforcement) and the portal (navigation only).

| Role | Access |
|---|---|
| **Super Admin** | Every permission, including `admin.roles.manage` and `platform.settings.manage` (never delegable). |
| **Platform Manager** | Only what is granted. The invite preset covers venues, bookings, customers, campaigns, announcements and refund requests; finance is opt-in. Cannot assign roles or manage anyone at or above their level. |
| **Specialist** | Only what is granted. Presets: venue verification, marketing, finance, support. |

Invariants (API-enforced and tested):

- Every admin route declares its permission; a route without one is refused (`guard.test.ts` checks every route).
- Nobody can change their own role, permissions or status; a person can only grant permissions they hold.
- The last active Super Admin cannot be demoted or suspended. The check runs in a transaction that locks all Super Admin rows and re-reads the actor, so two admins demoting each other cannot both succeed.
- Sensitive actions (staff changes, venue approval/suspension, refund approval/payout, offer activation, campaign approval, settings, customer suspension) need a **re-confirmation** within the last 10 minutes (your password, or an authenticator code when two-step sign-in is on); the portal prompts and retries automatically.

## Sign-in and sessions

- Email + password (scrypt, N=2^17). Optional two-step sign-in (`ADMIN_MFA_REQUIRED=true`): TOTP authenticator with single-use recovery codes (keyed hashes). Turning it on later requires each staff member to enrol through a reset link. **Recommended before the portal is reachable from the internet.**
- 5 wrong attempts lock the account for 15 minutes; per-email and per-route rate limits apply. When enabled, TOTP codes cannot be replayed.
- Sessions: opaque tokens (only a SHA-256 digest is stored), 30-minute idle timeout, 12-hour maximum, revocable per device, by the owner or by an admin. Password changes and role changes end other sessions.
- There is no email service yet: invites and resets produce a **one-time link shown once** to the issuing admin, to be delivered privately (expires in 72 h / 24 h).

## Operations

**Venues.** `DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED | REJECTED | CHANGES_REQUESTED`, plus
`APPROVED ⇄ SUSPENDED`. Only `APPROVED` venues are listed, have availability, or accept bookings
(checked inside the booking transaction, so no client can bypass it). Owners apply via
`/api/v1/owner/applications` (documents: PDF/JPEG/PNG/WebP ≤ 5 MB, identified by content, stored in
`UPLOAD_DIR` outside any web root, downloadable only by staff with `venues.documents.view`, every
download audited). Staff can onboard venues they already have data for (*Venues → Onboard a venue*);
these still need approval. On approval the owner becomes a venue owner and the **slot planner**
creates hourly slots for 14 days from the opening hours (refreshed hourly).

**Money model.** GMV = booking totals (including what players pay at the venue). Collected online =
verified eSewa advances. Commission = Kheldim revenue. Offers discount the **court price only** and
must name who funds them:

| Funded by | Customer pays | Kheldim commission | Venue share |
|---|---|---|---|
| Kheldim | total − discount | commission − discount (may go negative = subsidy) | unchanged |
| Venue | total − discount | unchanged | share − discount |

Coupon rules (dates, venues, sports, minimum, first booking, per-user and total limits) are checked
in the booking transaction with a row lock on the offer, so concurrent bookings cannot exceed limits.
Offer terms lock after the first redemption.

**Refunds.** Nothing moves money automatically: request (one person) → approve (a different person;
also a database constraint) → pay in the eSewa merchant portal → record the eSewa refund reference.
Refunds can never exceed what was paid online. Admins cannot mark a payment as paid; *Re-verify with
eSewa* only asks eSewa again.

**Announcements.** Home banners, cards and pop-ups with schedule, expiry, audience, priority and
pop-up frequency. Buttons may only open allowlisted in-app destinations (`parseDeepLink`). Marketing
content is always dismissible; only critical/maintenance notices may persist. The app reads
`GET /api/v1/content/announcements` (cached ~60 s) and renders plain text only.

**Push campaigns.** Draft → submit → approve and schedule → send once. Audiences come from real data
(all, city or sport by booking history, venue customers, new, inactive, no bookings, venue owners) and
always exclude suspended users and people who opted out of marketing (`PATCH /users/me
{ marketingPushOptOut }`). Campaigns above the configurable threshold (default 2,000) need a second
approver; identical content within 24 h needs an explicit reason. The dispatcher claims a campaign
with `FOR UPDATE SKIP LOCKED` and fans out with unique per-user references, so a scheduled campaign
cannot run twice and crash recovery does not duplicate. Delivery uses the existing FCM outbox.
Reported outcomes are FCM's: "accepted by Firebase" is **not** proof the phone displayed it.

**Emergency controls** (*Platform settings*, Super Admin): pause new bookings (walk-ins still
allowed), maintenance notice (served in `/config`), commission override for new bookings, campaign
four-eyes threshold.

## Audit log

`AuditEvent` records actor, action, record, before/after values (credential-like fields redacted),
reason and request ID, written in the same transaction as the change. A database trigger rejects
`UPDATE`, `DELETE` and `TRUNCATE`; deletion is only possible inside a transaction that sets
`kheldim.audit_purge = 'on'` (retention jobs, isolated test cleanup).

## Production notes (VPS)

- Serve the portal on its own host (e.g. `admin.kheldim.com.np`) over HTTPS behind the reverse proxy; in
  production the cookie is `__Host-`, `Secure`, `HttpOnly`, `SameSite=Strict`. Keep the API reachable
  from the portal on a private address; `KHELDIM_API_URL` may be loopback.
- Forward the real client IP (`X-Forwarded-For`) from the proxy to the portal.
- Back up `UPLOAD_DIR` with the database; run only one API replica with the slot planner and campaign
  dispatcher enabled if you scale out (`SLOT_PLANNER_ENABLED`, `CAMPAIGNS_ENABLED`).

## Tests

```bash
npm test                               # unit tests (permissions, crypto/TOTP, guard coverage, staff rules, coupons, refunds, campaigns)
RUN_INTEGRATION=true npm test          # + PostgreSQL/Redis: last-Super-Admin race, coupon race, campaign claim-once,
                                       #   append-only audit, unapproved-venue bookings, invite → password sign-in and invite → two-step sign-in
npm run typecheck && npm run lint && npm run admin:build
```

## Not yet built

Customer support tickets (support uses customer, booking and refund screens), email delivery of
invites/resets, an owner application screen in the mobile app (the API exists), the coupon field
in the mobile checkout (`couponCode` is accepted by `POST /bookings`), owner-side court/price
editing, automated eSewa refunds and settlement payouts (the settlement report is an estimate), and
WebAuthn/passkeys for staff.
