# NestSMS OTP and booking reminders

## Current configuration

The existing NestJS/Prisma/PostgreSQL backend, Redis OTP storage, BullMQ queues,
React Native login screen and authenticated sessions are retained. Previously,
OTP sending used a generic Bearer gateway and development API responses exposed
the generated code. Real authentication now uses NestSMS templates and never
returns the code. The isolated mobile demo remains a labelled mock with no SMS.

The supplied active, verified **Verification** template is configured in the
ignored `.env.sandbox.local` and `.env.runtime.local` files:

```dotenv
SMS_MODE=nestsms
NESTSMS_API_KEY=
NESTSMS_OTP_TEMPLATE_ID=9e297afe-fe2b-4d2d-9171-9261d6a3ae3d
NESTSMS_OTP_VARIABLES='{"company_name":"Keldim","otp":"$otp","time":"5 minutes"}'
NESTSMS_SENDER_ID=
SMS_REMINDERS_ENABLED=false
```

The template UUID and exact placeholder names came from the account holder.
`$otp` is replaced only on the server with a cryptographically generated six-digit
code. `time` agrees with the five-minute challenge expiry. No template UUID or
variable names are guessed. The optional sender uses your approved sender, or
the account default when blank.

**The API key remains unset.** The repeatedly pasted key is the same exposed key;
it was not copied into source or environment files. In NestSMS, use **API
Integration → API Token** to create a replacement and revoke the exposed token
using the dashboard controls or provider support. Set the new value locally in
`NESTSMS_API_KEY`; never send it in chat or use `EXPO_PUBLIC_*` for SMS settings.
Keep reminders disabled until configuration and controlled device tests pass.

The launcher derives `.env.runtime.local` from `.env.sandbox.local`; edit the
latter as the persistent source. Runtime serialization preserves the template's
JSON quoting and other operator settings. Deployment uses its existing secret
manager/environment instead of these local files.

## Provider contract and delivery limitations

The adapter follows the [official NestSMS API documentation](https://nestsms.com/docs)
and the supplied account endpoint, `https://auth.nestsms.com/api/v1/sms`:

- `POST /send`: `X-API-Key`, template variables and `message_type: "otp"` for
  OTP; raw text with `message_type: "transactional"` for booking reminders.
- `GET /balance`: documented wallet and usage data, available server-side.
- `GET /status/:id`: a returned message/batch UUID, **never `job_id`**.

Requests have a ten-second timeout and reject redirects. Only read-only GETs
receive bounded automatic network retries. Explicit rejected rate limits use
backoff/jitter and respect the provider's wait time. POST timeouts, network/5xx
failures and malformed success acknowledgments may have been accepted: they
never automatically send again. Credentials, OTPs, raw responses and message
bodies are excluded from logs and stored error metadata.

The public docs contradict themselves: the send example returns a queue job ID
while the status reference describes a message UUID. Legacy job-only responses
are recorded as **queued, untrackable**. Only actual returned `message_id` and
`batch_id` values are stored for status lookup. No identifier conversion or extra
provider endpoint is invented. Public docs do not define a batch aggregate
response; unsupported shapes remain unknown and need the provider's current
schema. Queued/accepted never means delivered or phone-verified.

The receipt worker leases at most ten due checks per minute per instance, uses
backoff/jitter, and stops after eight checks or expiry. It never submits an SMS.
Provider delivery state is separate from OTP ownership and booking/payment state.

## OTP security and mobile flow

- The SMS code is the second step of every sign-in; there is no code-only sign-in.
  Each `start` checks the first step, then texts the code; each `verify` consumes it:
  - Create account: `POST /api/v1/auth/register/start` (name, number, password),
    then `/auth/register/verify`. This saves the account but does not sign in.
  - Log in: `/auth/login/start` (number, password), then `/auth/login/verify`.
    Only numbers with an account (a password) can log in; five wrong passwords
    lock login for 15 minutes.
  - Forgot password: `/auth/password/reset/start` (number), then
    `/auth/password/reset/verify` (code, new password); signs out other devices.
  - Passwords need 8+ characters with upper and lower case, a number and a symbol.
- A used code lifts the 60-second resend wait, so logging in straight after
  creating an account can text a fresh code. The hourly and daily limits still apply.
- Accept local `98XXXXXXXX`, `97XXXXXXXX` and `+977` forms; store canonical
  `+977` numbers and send the provider its supported local ten digits.
- HMAC hashes, five-minute Redis TTL, atomic challenge replacement and atomic
  one-time consumption. Five failed guesses invalidate the challenge.
- Resend cooldown: 60 seconds. Sliding per-phone limits: five/hour and ten/day.
  Shared Redis IP limits: five/minute and thirty/hour; controller limits apply
  to send and verify requests too. Keys hash phone/IP values.
- Missing template/key fails before generating/sending a challenge. Known
  rejections invalidate only their own challenge; ambiguous sends leave a
  possibly received code usable until expiry, without resubmission.
- `User.phoneVerifiedAt` is set only after code consumption succeeds. Registration
  creates the account then (no session). Sending alone does not verify it.
- Existing profile editing permits name changes only. No unverified phone-change
  endpoint was added. Legacy users are not marked verified by migration.

The login UI preserves registration/navigation and now displays cooldown,
resend, expiry, invalid-code and provider-error states. After an ambiguous network
error, the user can choose **Enter a code I received**. Actual API responses
contain only expiry/cooldown metadata, with generic messages for all accounts.

The server currently does not trust arbitrary forwarded-IP headers. Production
reverse proxies must forward genuine client addresses and configure only trusted
proxy hops; otherwise IP limits conservatively group users at the proxy address.
Do not enable unrestricted proxy trust to bypass those limits.

## Reminder policy and recovery

`SmsReminderWorker` starts with the API when `SMS_MODE=nestsms`, a key is present,
and `SMS_REMINDERS_ENABLED=true`. Existing FCM reminders remain separate.

PostgreSQL stores the durable schedule; BullMQ provides delayed wake-ups. A
bounded, indexed, paginated reconciler recovers jobs after restarts. Scheduled
time is the UTC booking start minus 20 minutes; display uses `Asia/Kathmandu`.
For a noon Nepal booking, the due time is 11:40 AM Nepal time.

Each booking/start-time snapshot has a unique reminder row and atomic dispatch
claim. Before sending, workers re-read confirmed status, current start time,
server-verified non-simulated payment and eligible phone. A public booking UUID
prefix is used; private entry credentials and payment identifiers are excluded.
Actual customer/venue names are bounded and control characters removed.

- Confirmed **inside** the 20-minute window: skip SMS, no immediate catch-up.
- Confirmed at/before the due time: send at due time; delayed processing is
  allowed for up to five minutes, always before play starts.
- Rescheduled before sending: invalidate the old snapshot and schedule the new
  start. A newly observed reschedule already inside its window is skipped.
  Existing application screens have no rescheduling API; no new booking editing
  workflow is fabricated. The worker supports changed starts and tests them.
- Cancelled or expired: skip pending sends on execution. SMS accepted before a
  cancellation cannot be recalled; a cancellation racing after the final check
  can overlap provider acceptance.
- Timeout, crash after claiming, or accepted-send receipt-write failure:
  `UNKNOWN`, no automatic resend. This chooses possible omission over duplicate
  paid SMS because the documented provider API has no idempotency key.
- Only definitively rejected rate limits retry, within the reminder's relevance
  window. Authentication, balance and permission failures need operator review.

Reminder states are `PENDING`, `DISPATCHING`, `ACCEPTED`, `SKIPPED`, `FAILED`,
`UNKNOWN`. `ACCEPTED` is queue acknowledgment. `SmsDelivery` separately tracks
`QUEUED`, `DELIVERED`, `FAILED` and `UNKNOWN`. Do not manually reset an unknown
send to pending until its outcome has been checked with the provider. Choose
retention/pruning policies for these operational records. Production Redis
should use persistent storage/AOF; the existing Docker setup already does.

## Files and migration

No dependencies were added. FCM, payments and unrelated screens are retained.

- New provider: `backend/api/src/nestsms.ts`, `nestsms.test.ts`.
- OTP: `backend/api/src/auth.ts`, `auth.otp.test.ts`,
  `auth.otp.integration.test.ts`.
- Reminder: `backend/api/src/sms-reminders.ts`, `sms-reminders.test.ts`,
  `sms-reminders.integration.test.ts`.
- Receipt worker: `backend/api/src/sms-delivery.ts`, `sms-delivery.test.ts`.
- Wiring/configuration: `backend/api/src/main.ts`, `core.ts`, `payments.ts`,
  `owner.ts`, root `.env.example`.
- Schema: `backend/api/prisma/schema.prisma` and additive migration
  `202610230002_nestsms` (`User.phoneVerifiedAt`, `Booking.confirmedAt`,
  `SmsReminder`, `SmsDelivery`, indexes and uniqueness).
- Shared phone/API types: `packages/domain/src/index.ts`, `domain.test.ts`.
- Mobile: `apps/mobile/app/login.tsx`, `apps/mobile/src/lib/gateway.ts`.
- Launcher/test helpers: `scripts/server-env.cjs`, `start-sandbox-api.cjs`,
  `configure-esewa-sandbox.cjs`, `check-push-integration.cjs`,
  `check-live-booking.cjs`, `backend/api/src/server-env.test.ts`.
- This guide and ignored local server files with template configuration only.

## PowerShell commands and safe tests

From the repository root, with the existing PostgreSQL and Redis running:

```powershell
Set-Location 'C:\Users\Naveen\Downloads\Nepal Indoor Sports Platform'
npm run db:generate
npm run sandbox:migrate
npm run build
npm run api:sandbox
```

The API owns the reminder and receipt workers; keep it running. Use a second
terminal for `npm run mobile:sandbox`. No new mobile package/native rebuild is
required for SMS because the mobile application calls the existing backend.
Restart the API after changing the provider settings.

Run mocked checks (no SMS requests or charges):

```powershell
npm run typecheck
npm run lint
npm test
node --env-file=.env.runtime.local scripts/check-push-integration.cjs --sms --bookings
```

The last command creates a guarded fresh loopback test database, migrates it,
runs actual PostgreSQL reminder/concurrency tests and Redis OTP expiry/replay
tests with fake SMS adapters, runs booking/payment regressions, then drops only
that temporary database. It does not migrate the application's sandbox.

To test reminders without waiting 20 minutes, run
`npx vitest run backend/api/src/sms-reminders.test.ts`. Tests inject noon Nepal
bookings and an 11:40 clock, fake the provider and verify cancellation,
rescheduling, safe retries and duplicate prevention. They do not create a real
paid booking or send a real text.

After rotating the key, checking the approved template/sender and wallet balance,
a manual physical-phone test can use the ordinary registration screen. A live
OTP request incurs provider usage; automated tests do not perform it. Check the
received code, verify once, then confirm replay fails and ownership is recorded.
Enable reminders only when ready for actual transactional SMS to confirmed
customers. Live delivery is not established by unit tests or queued responses.

Verification results are recorded in the final implementation report. Rotated
API-key configuration and authorized physical-phone delivery remain outstanding.
